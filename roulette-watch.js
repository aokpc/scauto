// roulette-watch.js — memory_roulette のストリップ位置・速度・フレーム内パネルを測る
// 使い方: shinycolors.enza.fun の DevTools コンソールに貼り付けて実行。
//   rouletteWatch(15)        // 15秒間、50msごとにサンプリング（既定15秒、上限30秒）
//   rouletteWatch(15, 30)    // 間隔30ms（下限20ms）
// 前提: probe v0.13.9+ が入っていること（snapshot / imagesUnderDetailed /
// getConsole を使う）。ルーレット表示中に開始すること。
// 読み取り専用: snapshot() と imagesUnderDetailed()（内部で getGlobalPosition）
// だけを呼び、ゲーム側のオブジェクトには何も書き込まない。タップもしない。
// 測るもの:
//   - ルーレット司令塔: semanticEvents から judgeMemorySkillRoulette を持つ
//     ノードを探す（固定パスではない。fes では (render-hook root)/0/0/12、
//     プロデュースのバトルでは /0/0/11 だった）
//   - パネル列: 司令塔 + '/3' の imagesUnderDetailed。234×178 のパネル20枚、
//     file が memory_roulette_good/<id>.png か ..._bad/<id>.png かで成否が分かる
//   - フレーム: memory_select_frame.png の中心 x（実測 568、画面中心と一致）。
//     パネル中心 ±117px の範囲に 568 が入るパネルが「フレーム内」
//   - 速度: 先頭パネル中心 x の移動量 / 経過時間（px/s。左向きが正）
//     実測: 2枚のスナップショット間（74ms）で 110.92px 左へ ≒ 1500px/s
// 終了条件: 指定秒数、ルーレット消失（パネルが3回連続で取れない）、
// 停止（速度がほぼ0のまま5回連続）のいずれか。結果は window.__rouletteWatchLast
// にも残る。ログは __scProbe.getConsole()（v0.13.9）経由で出すので、
// ゲームに console を書き換えられていても DevTools に出る。
// 終了時に console.table で全サンプルと、速度の平均・最大・前半/後半の比較
// （減速プロファイルの有無）、フレームを通過したパネルの遷移、最終フレーム内
// パネルの good/bad を出す。
(function (global) {
  function rouletteWatch(seconds, intervalMs) {
    var probe = global.__scProbe;
    if (!probe || typeof probe.snapshot !== 'function' ||
        typeof probe.imagesUnderDetailed !== 'function') {
      var c0 = (global.console && global.console.log) || function () {};
      c0('[roulette-watch] __scProbe.snapshot / imagesUnderDetailed が見つかりません。probe v0.13.9+ を入れてください');
      return null;
    }
    var clog = (typeof probe.getConsole === 'function')
      ? probe.getConsole() : global.console;
    function log() {
      try { clog.log.apply(clog, arguments); } catch (e) { /* noop */ }
    }
    function table(rows) {
      try { clog.table(rows); } catch (e) { log(JSON.stringify(rows)); }
    }

    var durMs = Math.max(1, Math.min(30, seconds || 15)) * 1000;
    var interval = Math.max(20, intervalMs || 50);
    var PANEL_HALF = 117; // パネル幅 234 の半分
    var FRAME_FALLBACK_X = 568;

    // ---- ルーレット司令塔とフレーム中心を1枚のスナップショットから特定 ----
    var snap = null;
    try { snap = probe.snapshot(); } catch (e) { snap = null; }
    if (!snap) {
      log('[roulette-watch] snapshot() が取れませんでした');
      return null;
    }
    var rootPath = null;
    (snap.semanticEvents || []).forEach(function (e) {
      if (e.events && e.events.indexOf('judgeMemorySkillRoulette') !== -1) {
        rootPath = e.path;
      }
    });
    var frameX = FRAME_FALLBACK_X;
    (snap.images || []).forEach(function (im) {
      if (im.file === 'memory_select_frame.png') {
        if (im.center && typeof im.center.x === 'number') frameX = im.center.x;
        if (!rootPath && im.path) {
          rootPath = im.path.slice(0, im.path.lastIndexOf('/'));
        }
      }
    });
    if (!rootPath) {
      log('[roulette-watch] ルーレットが見つかりません（judgeMemorySkillRoulette / memory_select_frame.png なし）。ルーレット表示中に実行してください');
      return null;
    }
    var panelsPath = rootPath + '/3';
    log('[roulette-watch] root=' + rootPath + ' frameX=' + frameX +
      ' interval=' + interval + 'ms dur=' + (durMs / 1000) + 's');

    var rows = [];
    var startedAt = Date.now();
    var prevStripX = null;
    var prevT = null;
    var missing = 0;      // パネルが取れなかった連続回数
    var stillCount = 0;   // 速度ほぼ0の連続回数
    var lastPattern = null;
    var frameTrail = [];  // {t, idx, result} フレーム内パネルが変わるたびに記録
    var lastFrameKey = null;
    var finished = false;

    function panelResult(file) {
      if (!file) return '?';
      if (file.indexOf('memory_roulette_good') !== -1) return 'G';
      if (file.indexOf('memory_roulette_bad') !== -1) return 'b';
      return '?';
    }

    function sample() {
      if (finished) return;
      var nowMs = Date.now();
      var t = Math.round((nowMs - startedAt) / 10) / 100;
      var panels = null;
      try { panels = probe.imagesUnderDetailed(panelsPath) || []; } catch (e) { panels = []; }
      // パネルだけに絞り、ストリップ順（パス末尾の番号順）に並べる
      panels = panels.filter(function (im) {
        return im.file && im.file.indexOf('memory_roulette_') !== -1 && im.center;
      }).sort(function (a, b) {
        var ai = parseInt(String(a.path).split('/').pop(), 10);
        var bi = parseInt(String(b.path).split('/').pop(), 10);
        return ai - bi;
      });
      if (panels.length === 0) {
        missing++;
        if (missing >= 3) { finish('ended'); return; }
        setTimeout(sample, interval);
        return;
      }
      missing = 0;
      var pattern = panels.map(function (p) { return panelResult(p.file); }).join('');
      if (pattern !== lastPattern) {
        if (lastPattern !== null) log('[roulette-watch] pattern changed: ' + lastPattern + ' -> ' + pattern);
        lastPattern = pattern;
      }
      var stripX = Math.round(panels[0].center.x * 100) / 100;
      var speed = null;
      if (prevStripX !== null && nowMs > prevT) {
        speed = Math.round((prevStripX - stripX) / (nowMs - prevT) * 1000 * 100) / 100;
      }
      prevStripX = stripX;
      prevT = nowMs;
      var framePanel = null;
      for (var i = 0; i < panels.length; i++) {
        var cx = panels[i].center.x;
        if (frameX >= cx - PANEL_HALF && frameX <= cx + PANEL_HALF) {
          framePanel = { idx: i, result: panelResult(panels[i].file) };
          break;
        }
      }
      var frameKey = framePanel ? (framePanel.idx + framePanel.result) : '-';
      if (frameKey !== lastFrameKey) {
        frameTrail.push({ t: t, idx: framePanel ? framePanel.idx : null,
          result: framePanel ? framePanel.result : null });
        lastFrameKey = frameKey;
      }
      rows.push({ t: t, stripX: stripX,
        speed: speed, frameIdx: framePanel ? framePanel.idx : null,
        frame: framePanel ? framePanel.result : null });
      if (speed !== null && Math.abs(speed) < 1) {
        stillCount++;
        if (stillCount >= 5) { finish('stopped'); return; }
      } else {
        stillCount = 0;
      }
      if (nowMs - startedAt >= durMs) { finish('timeout'); return; }
      setTimeout(sample, interval);
    }

    function meanSpeed(rs) {
      var vs = rs.map(function (r) { return r.speed; })
        .filter(function (v) { return typeof v === 'number'; });
      if (!vs.length) return null;
      var s = 0;
      vs.forEach(function (v) { s += v; });
      return Math.round(s / vs.length * 100) / 100;
    }

    function finish(reason) {
      if (finished) return;
      finished = true;
      var speeds = rows.map(function (r) { return r.speed; })
        .filter(function (v) { return typeof v === 'number'; });
      var maxSpeed = speeds.length
        ? Math.round(Math.max.apply(null, speeds) * 100) / 100 : null;
      var third = Math.max(1, Math.floor(rows.length / 3));
      var firstMean = meanSpeed(rows.slice(0, third));
      var lastMean = meanSpeed(rows.slice(rows.length - third));
      var lastRow = rows[rows.length - 1];
      var summary = {
        reason: reason,
        rootPath: rootPath,
        frameX: frameX,
        samples: rows.length,
        durationSec: rows.length
          ? Math.round((rows[rows.length - 1].t) * 100) / 100 : 0,
        pattern: lastPattern,
        meanSpeed: meanSpeed(rows),
        maxSpeed: maxSpeed,
        firstThirdMeanSpeed: firstMean,
        lastThirdMeanSpeed: lastMean,
        decelerating: (firstMean !== null && lastMean !== null)
          ? (lastMean < firstMean * 0.8) : null,
        frameTrail: frameTrail,
        finalFrame: lastRow
          ? { idx: lastRow.frameIdx, result: lastRow.frame } : null,
      };
      global.__rouletteWatchLast = summary;
      log('[roulette-watch] 終了: ' + reason + ' samples=' + rows.length +
        ' pattern=' + (lastPattern || '-') +
        ' meanSpeed=' + summary.meanSpeed + 'px/s max=' + maxSpeed +
        ' firstThird=' + firstMean + ' lastThird=' + lastMean +
        (summary.decelerating ? ' → 減速している' : '') +
        ' finalFrame=' + (lastRow ? (lastRow.frameIdx + ':' + lastRow.frame) : '-'));
      table(rows);
      log('[roulette-watch] frameTrail: ' + JSON.stringify(frameTrail));
      log('[roulette-watch] summary は window.__rouletteWatchLast に保存済み');
      return summary;
    }

    setTimeout(sample, 0);
    return { stop: function () { finish('manual'); } };
  }

  global.rouletteWatch = rouletteWatch;
})(typeof window !== 'undefined' ? window : this);
