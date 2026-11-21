// gauge-watch.js — フェス・タイミングゲージのマスク幅と照準位置を測る
// 使い方: shinycolors.enza.fun の DevTools コンソールに貼り付けて実行。
//   gaugeWatch(10)   // 10秒間、200msごとにサンプリング（既定10秒、上限30秒）
// 前提: probe v0.13.7+ が入っていること（__scProbe.state.pixi.lastRoot を使う）。
// 読み取り専用: getBounds() / getGlobalPosition() だけを呼び、ゲーム側の
// オブジェクトには何も書き込まない。watchTree は座標しか見ないため、
// マスク幅の変化はこのスニペットでないと検出できない。
// 測るもの:
//   - gauges (render-hook root)/0/0/11/2 の5枚のマスク幅
//     gaugeGood2 / gaugePerfect / gaugeGood / gaugeNormal / gaugeMiss
//     （2026-11-14 12:51 の gauge.txt 時点: 314 / 221.89 / 212.62 / 144.64 / 73.57）
//   - 照準 (render-hook root)/0/0/12/3 の global x（前回 rangeX 約298.56）
// 終了時に console.table で全サンプルと、各マスク幅の min/max、
// perfect 窓の画面座標（左端480.5 + マスク幅）を出す。
// マスク幅がサンプル間で 0.01px 以上変われば「動いた」と報告する。
(function (global) {
  function gaugeWatch(seconds) {
    var durMs = Math.max(1, Math.min(30, seconds || 10)) * 1000;
    var names = ['gaugeGood2', 'gaugePerfect', 'gaugeGood', 'gaugeNormal', 'gaugeMiss'];
    var rows = [];
    var startedAt = Date.now();
    function byPath(path) {
      var root = global.__scProbe && global.__scProbe.state &&
        global.__scProbe.state.pixi && global.__scProbe.state.pixi.lastRoot;
      if (!root) return null;
      var parts = String(path).split('/');
      var node = root;
      for (var i = 1; i < parts.length; i++) {
        var idx = parseInt(parts[i], 10);
        if (!node || !node.children || !node.children[idx]) return null;
        node = node.children[idx];
      }
      return node;
    }
    function num(fn) {
      try { var v = fn(); return (typeof v === 'number' && isFinite(v)) ? Math.round(v * 100) / 100 : null; }
      catch (e) { return null; }
    }
    function sample() {
      var row = { t: Math.round((Date.now() - startedAt) / 100) / 10 };
      var gauges = byPath('(render-hook root)/0/0/11/2');
      names.forEach(function (n) { row[n] = null; });
      if (gauges && gauges.children) {
        for (var i = 0; i < gauges.children.length; i++) {
          var sp = gauges.children[i];
          var nm = null;
          try { nm = sp.name; } catch (e) { /* ignore */ }
          if (names.indexOf(nm) === -1) continue;
          var mask = sp.children && sp.children[0];
          row[nm] = num(function () {
            return (mask || sp).getBounds().width;
          });
        }
      }
      var ret = byPath('(render-hook root)/0/0/12/3');
      row.reticleX = ret ? num(function () { return ret.getGlobalPosition().x; }) : null;
      rows.push(row);
      if (Date.now() - startedAt >= durMs) { finish(); return; }
      setTimeout(sample, 200);
    }
    function finish() {
      console.table(rows);
      var summary = {};
      names.concat(['reticleX']).forEach(function (k) {
        var vals = rows.map(function (r) { return r[k]; })
          .filter(function (v) { return typeof v === 'number'; });
        if (!vals.length) { summary[k] = 'no data'; return; }
        var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
        summary[k] = { min: mn, max: mx, moved: Math.round((mx - mn) * 100) / 100 };
      });
      console.log('gaugeWatch summary (samples=' + rows.length + '):', summary);
      var pg = summary.gaugePerfect, gd = summary.gaugeGood;
      if (pg && pg.min !== undefined && gd && gd.min !== undefined) {
        console.log('perfect窓の画面x (左端480.5基準): ' +
          (480.5 + gd.max) + ' 〜 ' + (480.5 + pg.max) +
          ' (幅 ' + Math.round((pg.max - gd.max) * 100) / 100 + 'px)');
      }
      var anyMoved = names.some(function (k) {
        return summary[k] && summary[k].moved > 0.01;
      });
      console.log(anyMoved
        ? 'マスク幅が動いた → 判定ゾーンはアピール/難易度で変わる可能性あり'
        : 'マスク幅は不変 → 判定ゾーンは固定値として扱える');
    }
    sample();
    return 'gaugeWatch: sampling for ' + (durMs / 1000) + 's';
  }
  global.gaugeWatch = gaugeWatch;
  return gaugeWatch;
})(typeof window !== 'undefined' ? window : globalThis);
