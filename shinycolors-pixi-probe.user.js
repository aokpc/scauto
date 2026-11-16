// ==UserScript==
// @name         ShinyColors Pixi Probe (Phase 0, read-only)
// @namespace    https://shinycolors.enza.fun/probe
// @version      0.14.0
// @description  シャニマス (enza-game.js / PixiJS) の描画構造を調査・操作するプローブ。Phase 4: rAF ゲートによるフリーズ/フレームステップ/スローモーション＋タイマーゲート。
// @author       Muse (for Keisuke)
// @match        https://shinycolors.enza.fun/*
// @match        https://enza.fun/*
// @run-at       document-start
// @grant        none
// @license      MIT
// ==/UserScript==

/*
 * Phase 0 プローブの目的 (検討メモの5つの分岐点に答えること):
 *   Q1. window.PIXI は露出しているか (VERSION / 主要クラス)
 *   Q2. stage / renderer インスタンスにページ側グローバルから到達できるか
 *   Q3. テキストは PIXI.Text の文字列として読めるか (ダメなら fillText フック経由か)
 *   Q4. テクスチャ名に意味があるか、ハッシュ化されているか
 *   Q5. シーン遷移で URL は変わるか (SPA ルーティングの観測)
 *
 * 読み取り専用の範囲 (Phase 0/1):
 *   - ゲーム側関数の呼び出し: しない (ダンプ時の getBounds / getGlobalPosition /
 *     eventNames など、状態を変えない取得系メソッドだけを手動ダンプ時に呼ぶ)
 *   - ネットワーク送信: しない (結果はローカルで JSON 保存 / コピーするだけ)
 *   - getContext の属性改変 (preserveDrawingBuffer 強制など): しない
 *
 * Phase 2 で加わった例外 (手動実験のみ):
 *   - __scProbe.tap(name) またはパネルの「タップ実験」を押したときだけ、
 *     指定ボタン中心へ合成イベント列を1回送る。自動ループや連続実行は無い。
 *     どの列 (pointer / touch / mouse / full) が enza の tap 処理に通るかを
 *     確かめるのが目的で、送信前後のスナップショット差分で反応を判定する。
 *
 * v0.12.0: 時間操作系は分離した。
 *   - v0.7.0–v0.11.0 で搭載した rAF ゲート (フリーズ/ステップ/低速)、
 *     仮想時計 (performance.now / Date / AudioContext)、タイマーゲート、
 *     メディア速度は、実機でフェス照準を遅くできることが確認できた
 *     一方で副作用が大きいため、本体から撤去した。必要なときだけ
 *     併用する別スクリプト shinycolors-time-control.user.js に移して
 *     あり、API は window.__scTime (本体とは干渉しない)。
 *   - 本体はページの時計・タイマー・rAF に一切触らない。
 *
 * 注意:
 *   - @grant none でページ本体と同じコンテキストで動く。document-start で
 *     フックを仕掛けるため、Tampermonkey の設定でユーザースクリプトの
 *     早期注入が有効であること。インストール時点で既に読み込まれていた
 *     スクリプト数はレポートに残るので、取りこぼしは後から判断できる。
 */

(function () {
  'use strict';

  if (typeof window === 'undefined') return;
  if (window.__scProbe) return; // 二重インストール防止

  var VERSION = '0.14.0';
  var NATIVE_DATE = Date; // 包摂前のネイティブ Date (プローブ内部用)
  var PREFIX = '[sc-probe]';

  // ---------------------------------------------------------------- utils
  function safe(fn, fallback) {
    try { return fn(); } catch (e) { return fallback; }
  }
  function nowIso() { return new NATIVE_DATE().toISOString(); }
  function trunc(s, n) {
    s = String(s);
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function ctorName(o) {
    return safe(function () {
      return o && o.constructor && typeof o.constructor.name === 'string'
        ? o.constructor.name : null;
    }, null);
  }
  function isCanvasEl(x) {
    return typeof HTMLCanvasElement !== 'undefined' && x instanceof HTMLCanvasElement;
  }
  function round2(n) {
    return typeof n === 'number' && isFinite(n) ? Math.round(n * 100) / 100 : null;
  }
  // -------------------------------------------------- console の取り戻し
  // ゲーム側が window.console を書き換えている (ログが飲まれる) ため、
  // 使える console を確保する。優先順位:
  //   1. 現在の window.console がネイティブなままならそれ
  //   2. このスクリプトの起動時 (document-start) に捕捉した console
  //   3. 非表示 iframe のレルムから取り直した console (上書きの影響を
  //      受けない。iframe は DOM に残したままにする — 外すとレルムごと
  //      死んで console が無効化されるブラウザがあるため)
  // ネイティブ判定は log 関数の toString に [native code] が含まれるか。
  var capturedConsole = safe(function () { return window.console; }, null);
  var iframeConsoleCache = null;
  function consoleLooksNative(c) {
    if (!c || typeof c.log !== 'function') return false;
    return safe(function () {
      return Function.prototype.toString.call(c.log)
        .indexOf('[native code]') !== -1;
    }, false);
  }
  function iframeConsole() {
    if (iframeConsoleCache) return iframeConsoleCache;
    var host = safe(function () {
      return document.body || document.documentElement;
    }, null);
    if (!host) return null; // DOM がまだ無い (document-start 直後など)
    var c = safe(function () {
      var ifr = document.createElement('iframe');
      ifr.style.display = 'none';
      safe(function () { ifr.setAttribute('aria-hidden', 'true'); }, null);
      host.appendChild(ifr);
      return ifr.contentWindow && ifr.contentWindow.console;
    }, null);
    if (c && typeof c.log === 'function') iframeConsoleCache = c;
    return iframeConsoleCache;
  }
  function getConsole() {
    var cur = safe(function () { return window.console; }, null);
    if (consoleLooksNative(cur)) return cur;
    if (consoleLooksNative(capturedConsole)) return capturedConsole;
    var f = iframeConsole();
    if (f) return f;
    return cur || capturedConsole || console;
  }
  function log() {
    var args = [PREFIX].concat(Array.prototype.slice.call(arguments));
    var c = getConsole();
    c.log.apply(c, args);
  }

  // ---------------------------------------------------------------- state
  var state = {
    version: VERSION,
    installedAt: nowIso(),
    readyStateAtInstall: safe(function () { return document.readyState; }, null),
    resourcesAtInstall: safe(function () {
      return performance.getEntriesByType('resource').length;
    }, null),
    canvasSeq: 0,
    canvasByEl: new WeakMap(),   // canvas element -> record
    canvasRecords: [],           // {id, el, contexts:[{type, attributes}]}
    fillTextByKey: new Map(),    // text\nfont -> {text, font, count, x, y}
    fillTextTotal: 0,
    urlTimeline: [],             // {at, method, href}
    pixi: { hookMethod: null, trapInstalled: false, pixiRef: null,
      patched: [], renderCalls: 0, roots: [], renderer: null, lastRoot: null },
    overlay: { el: null, ctx: null, visible: false, timer: null, highlight: null },
    ui: { win: null, timer: null, els: {}, rec: false, recLastAt: 0, highlightImagePath: null },
    lastSnapshot: null,
    seq: { running: false, stopRequested: false, executed: 0, log: [],
      maxSteps: 200, pollMs: 400, settleMs: 500, dryRun: false },
    flows: {
      // 無害な確認用: お知らせを開くだけ
      noticeDemo: [
        { waitButton: 'noticeButton' },
        { tap: 'noticeButton' },
        { sleep: 1000 },
        { log: 'notice opened' },
      ],
    },
    contexts: [], // 画面定義 [{name, conditions: [...], priority}] (getContext 用)
    tools: {}, // ユーザー定義ツール {名前: 関数}。{tool: '名前'} ステップから呼ばれる
    errors: [],
    lastReport: null,
    lastDump: null,
  };

  function pushError(where, e) {
    state.errors.push({ where: where, message: String(e && e.message || e), at: nowIso() });
    if (state.errors.length > 50) state.errors.shift();
  }
  function lastUrl() {
    return state.urlTimeline.length ? state.urlTimeline[state.urlTimeline.length - 1].href : null;
  }
  function noteUrl(method) {
    var href = safe(function () { return location.href; }, null);
    if (href && href !== lastUrl()) {
      state.urlTimeline.push({ at: nowIso(), method: method, href: href });
      if (state.urlTimeline.length > 500) state.urlTimeline.shift();
    }
  }
  noteUrl('initial');

  // ------------------------------------------------ 壁時計ユーティリティ
  // プローブ内部の経過計測用 (実時間)。時間操作系 (rAF ゲート / 仮想時計 /
  // タイマーゲート / メディア速度) は v0.12.0 で別スクリプト
  // shinycolors-time-control.user.js に分離した。本体はページの時計や
  // タイマーに一切触らない。
  function wallNow() { return NATIVE_DATE.now(); }

  // ------------------------------------------------ 診断: 座標ウォッチ
  // 実時間でノードのグローバル座標をサンプリングし、フリーズ中に
  // 座標が動くか (= 更新が rAF の外で起きているか) を切り分ける。
  var watchState = { samples: [] };
  function resolveNodeByPath(root, path) {
    var parts = String(path).split('/');
    var node = root;
    for (var i = 1; i < parts.length; i++) {
      var idx = parseInt(parts[i], 10);
      if (!node || !node.children || !node.children[idx]) return null;
      node = node.children[idx];
    }
    return node;
  }
  function watchPos(target, seconds) {
    var path = target;
    if (String(target).indexOf('(render-hook root)') !== 0) {
      var snap = snapshotNow();
      var pool = snap
        ? [].concat(snap.buttons, snap.candidates, snap.texts) : [];
      var hit = pool.filter(function (e) {
        return e.name === target || e.id === target || e.text === target;
      })[0];
      if (!hit) {
        return Promise.reject(new Error('watchPos: 対象が見つからない: ' + target));
      }
      path = hit.path;
    }
    var durMs = Math.max(1, Math.min(30, seconds || 5)) * 1000;
    var startedAt = wallNow();
    watchState.samples = [];
    return new Promise(function (resolve) {
      function finish() {
        var s = watchState.samples;
        var moved = s.some(function (sm, i) {
          return i > 0 && (sm.x !== s[0].x || sm.y !== s[0].y);
        });
        var rep = { path: path, samples: s, moved: moved };
        log('watchPos: moved=' + moved +
          ' samples=' + s.length + ' path=' + path);
        resolve(rep);
      }
      function tick() {
        var root = pickRoot();
        var node = root ? resolveNodeByPath(root, path) : null;
        var pos = node
          ? safe(function () { return node.getGlobalPosition(); }, null) : null;
        watchState.samples.push({
          tRealMs: Math.round(wallNow() - startedAt),
          x: pos ? round2(pos.x) : null,
          y: pos ? round2(pos.y) : null,
        });
        if (wallNow() - startedAt >= durMs) { finish(); return; }
        setTimeout(tick, 200);
      }
      tick();
    });
  }
  // 指定ノードの子孫を一括で座標ウォッチし、動いたノードだけを返す。
  // 動く部品のパスが分からないとき (例: timingGaugeGroup の中) 用。
  // 注意: 開始時点で列挙したノード参照を追うため、途中でノードが
  // 作り直される画面では古い参照を見続けることがある。
  function watchTree(path, seconds) {
    var root = pickRoot();
    var base = root ? resolveNodeByPath(root, path) : null;
    if (!base) {
      return Promise.reject(new Error('watchTree: パスが解決できない: ' + path));
    }
    var targets = [];
    (function walk(node, p) {
      targets.push({ path: p, node: node });
      var ch = node.children || [];
      for (var i = 0; i < ch.length && targets.length < 300; i++) {
        walk(ch[i], p + '/' + i);
      }
    })(base, path);
    var durMs = Math.max(1, Math.min(30, seconds || 5)) * 1000;
    var startedAt = wallNow();
    var stats = {};
    return new Promise(function (resolve) {
      function tick() {
        targets.forEach(function (t) {
          var pos = safe(function () { return t.node.getGlobalPosition(); }, null);
          if (!pos) return;
          var st = stats[t.path];
          if (!st) {
            st = stats[t.path] = { minX: pos.x, maxX: pos.x, minY: pos.y,
              maxY: pos.y };
          }
          if (pos.x < st.minX) st.minX = pos.x;
          if (pos.x > st.maxX) st.maxX = pos.x;
          if (pos.y < st.minY) st.minY = pos.y;
          if (pos.y > st.maxY) st.maxY = pos.y;
        });
        if (wallNow() - startedAt >= durMs) {
          var moved = Object.keys(stats).map(function (p) {
            var st = stats[p];
            return { path: p, rangeX: round2(st.maxX - st.minX),
              rangeY: round2(st.maxY - st.minY) };
          }).filter(function (r) {
            return r.rangeX > 0 || r.rangeY > 0;
          });
          var rep = { rootPath: path, watched: targets.length, moved: moved };
          log('watchTree: watched=' + targets.length + ' moved=' + moved.length +
            ' root=' + path);
          resolve(rep);
          return;
        }
        setTimeout(tick, 200);
      }
      tick();
    });
  }

  // ------------------------------------- 部分木からの情報取得 (条件分岐用)
  // rootPath (例: "(render-hook root)/0/0/12") 以下の表示中テキストと
  // 画像ファイル名を集める。自動操作の条件分岐 ({if} の textUnder /
  // imageUnder、waitTextUnder / waitImageUnder ステップ) の材料。
  // 非表示チェーン (visible=false の祖先を持つ) ノードは含めない。
  function imageFileOfInfo(info) {
    // textureInfo の結果から「画像ファイル名」を決める (フレーム名優先)
    if (!info) return null;
    var ids = info.textureCacheIds || [];
    for (var i = 0; i < ids.length; i++) {
      if (/\.(png|jpe?g|webp)$/i.test(ids[i])) return ids[i];
    }
    return ids[0] || info.label || null;
  }
  function imageFileOf(tex) {
    return imageFileOfInfo(textureInfo(tex));
  }
  function collectSubtree(rootPath) {
    var root = pickRoot();
    var base = root ? resolveNodeByPath(root, rootPath) : null;
    if (!base) return null;
    var texts = [];
    var images = [];
    (function walk(node, p, visibleChain) {
      var vis = visibleChain && safe(function () { return node.visible !== false; }, true);
      if (vis) {
        var t = safe(function () { return node.text; }, null);
        var tex = safe(function () { return node.texture; }, null);
        if (typeof t === 'string' && t) {
          var gp = safe(function () { return node.getGlobalPosition(); }, null);
          texts.push({ text: t, path: p,
            center: gp ? { x: round2(gp.x), y: round2(gp.y) } : null });
        }
        if (tex) {
          var file = imageFileOf(tex);
          if (file) {
            var gp2 = safe(function () { return node.getGlobalPosition(); }, null);
            images.push({ file: file, key: texKeyOf(tex), path: p,
              center: gp2 ? { x: round2(gp2.x), y: round2(gp2.y) } : null });
          }
        }
      }
      var ch = safe(function () { return node.children; }, null) || [];
      for (var i = 0; i < ch.length; i++) walk(ch[i], p + '/' + i, vis);
    })(base, rootPath, true);
    return { texts: texts, images: images };
  }
  function textsUnderDetailed(rootPath) {
    var c = collectSubtree(rootPath);
    return c ? c.texts : [];
  }
  function textsUnder(rootPath) {
    return textsUnderDetailed(rootPath).map(function (t) { return t.text; });
  }
  function imagesUnderDetailed(rootPath) {
    var c = collectSubtree(rootPath);
    return c ? c.images : [];
  }
  function imagesUnder(rootPath) {
    return imagesUnderDetailed(rootPath).map(function (im) { return im.file; });
  }
  function hasTextUnder(rootPath, sub) {
    // sub 省略時は「その下にテキストが1つでもあるか」の存在判定
    if (sub === undefined) return textsUnder(rootPath).length > 0;
    return textsUnder(rootPath).some(function (t) { return t.indexOf(sub) !== -1; });
  }
  function hasImageUnder(rootPath, name) {
    return imagesUnder(rootPath).some(function (f) {
      return f === name || f.indexOf(name) !== -1;
    });
  }

  // ------------------------------------------------- canvas / getContext
  function registerCanvas(el, source) {
    var rec = state.canvasByEl.get(el);
    if (!rec) {
      rec = { id: ++state.canvasSeq, el: el, source: source, contexts: [] };
      state.canvasByEl.set(el, rec);
      state.canvasRecords.push(rec);
    }
    return rec;
  }

  if (typeof HTMLCanvasElement !== 'undefined') {
    var origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, attributes) {
      var ctx = origGetContext.apply(this, arguments);
      safe(function () {
        var rec = registerCanvas(this, 'getContext');
        var attrs = null;
        if (attributes && typeof attributes === 'object') {
          attrs = {};
          Object.keys(attributes).forEach(function (k) {
            var v = attributes[k];
            if (typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string') {
              attrs[k] = v;
            }
          });
        }
        // 同じ type の再取得は記録を増やさない
        var dup = rec.contexts.some(function (c) { return c.type === type; });
        if (!dup) rec.contexts.push({ type: String(type), attributes: attrs });
      }.bind(this));
      return ctx;
    };
  }

  // --------------------------------------- 2D text hook (Pixi Text の内側)
  // PIXI.Text は内部のオフスクリーン 2D canvas に fillText で文字を描く。
  // stage に到達できない場合でも、ここで「描かれた文字列」だけは拾える。
  if (typeof CanvasRenderingContext2D !== 'undefined') {
    ['fillText', 'strokeText'].forEach(function (name) {
      var orig = CanvasRenderingContext2D.prototype[name];
      if (typeof orig !== 'function') return;
      CanvasRenderingContext2D.prototype[name] = function (text, x, y) {
        safe(function () {
          state.fillTextTotal++;
          if (typeof text !== 'string' || text === '') return;
          if (state.fillTextByKey.size >= 400) return; // 際限なく溜めない
          var font = safe(function () { return this.font; }.bind(this), null);
          var key = text + '\n' + font;
          var cur = state.fillTextByKey.get(key);
          if (cur) { cur.count++; }
          else state.fillTextByKey.set(key, { text: text, font: font, count: 1, x: x, y: y });
        }.bind(this));
        return orig.apply(this, arguments);
      };
    });
  }

  // ---------------------------------------------------------- URL 遷移
  if (typeof history !== 'undefined') {
    ['pushState', 'replaceState'].forEach(function (name) {
      var orig = history[name];
      if (typeof orig !== 'function') return;
      history[name] = function () {
        var r = orig.apply(this, arguments);
        noteUrl(name);
        return r;
      };
    });
    window.addEventListener('popstate', function () { noteUrl('popstate'); });
    window.addEventListener('hashchange', function () { noteUrl('hashchange'); });
  }

  // ------------------------------------------------------ Pixi 判定部品
  // 注意: プロパティを読むだけで例外になるオブジェクトが実在する。
  // 代表例は cross-origin の iframe の Window で、名前付きプロパティを
  // 読むと SecurityError になる (例: "Failed to read a named property
  // 'render' from 'Window'")。判定関数はすべて例外耐性を持たせ、
  // Window 系オブジェクトは走査対象から丸ごと外す。
  function isWindowLike(o) {
    return safe(function () {
      return Object.prototype.toString.call(o) === '[object Window]';
    }, false);
  }
  function looksLikeContainer(o) {
    return safe(function () {
      return !!o && typeof o === 'object'
        && Array.isArray(o.children)
        && typeof o.addChild === 'function';
    }, false);
  }
  function viewOf(o) {
    return safe(function () { return o.view || o.canvas || null; }, null);
  }
  function looksLikeRenderer(o) {
    return safe(function () {
      return !!o && typeof o === 'object'
        && typeof o.render === 'function'
        && isCanvasEl(viewOf(o));
    }, false);
  }
  function stageOf(o) {
    var s = safe(function () { return o.stage; }, null);
    return looksLikeContainer(s) ? s : null;
  }

  // ------------------------------------------- PIXI render フック (v0.2)
  // v0.1.1 の実測: PIXI 4.7.0 は window.PIXI に露出しているが、stage は
  // グローバルから到達できない (走査612件・候補0件)。インスタンスは
  // enza-game のクロージャ内にあるとみられる。
  // そこで PIXI 本体が window に代入される瞬間を defineProperty で捕まえ、
  // WebGLRenderer / CanvasRenderer の render() をラップする。render の
  // 第1引数は毎フレーム描かれるルート (stage) そのものなので、ゲーム側の
  // 保持場所を知らなくても描画ツリーを捕捉できる。ラップは記録だけで、
  // 戻り値と引数は素通しする。
  function captureRender(renderer, root) {
    var p = state.pixi;
    p.renderCalls++;
    if (renderer) p.renderer = renderer;
    if (!root || typeof root !== 'object') return;
    p.lastRoot = root;
    for (var i = 0; i < p.roots.length; i++) {
      if (p.roots[i].root === root) {
        p.roots[i].calls++;
        p.roots[i].lastAt = nowIso();
        return;
      }
    }
    p.roots.push({ root: root, firstAt: nowIso(), lastAt: nowIso(), calls: 1 });
    if (p.roots.length > 10) p.roots.shift();
    log('render root captured (children=' +
      safe(function () { return root.children.length; }, '?') + ')');
  }

  function patchPixi(pixi) {
    if (!pixi || typeof pixi !== 'object') return;
    state.pixi.pixiRef = pixi;
    ['WebGLRenderer', 'CanvasRenderer'].forEach(function (name) {
      var K = safe(function () { return pixi[name]; }, null);
      if (!K || !K.prototype) return;
      var orig = safe(function () { return K.prototype.render; }, null);
      if (typeof orig !== 'function' || orig.__scProbeWrapped) return;
      var wrapped = function (root) {
        captureRender(this, root);
        return orig.apply(this, arguments);
      };
      wrapped.__scProbeWrapped = true;
      wrapped.__scProbeOrig = orig;
      try {
        K.prototype.render = wrapped;
        state.pixi.patched.push(name);
      } catch (e) { pushError('patchPixi:' + name, e); }
    });
  }

  function installPixiCapture() {
    var p = state.pixi;
    var stored = safe(function () { return window.PIXI; }, null);
    if (stored) { p.hookMethod = 'preexisting'; patchPixi(stored); }
    try {
      Object.defineProperty(window, 'PIXI', {
        configurable: true, enumerable: true,
        get: function () { return stored; },
        set: function (v) {
          stored = v;
          p.hookMethod = p.hookMethod ? p.hookMethod + '+defineProperty' : 'defineProperty';
          patchPixi(v);
        },
      });
      p.trapInstalled = true;
    } catch (e) { pushError('installPixiCapture', e); }
    // 保険: PIXI が defineProperty で再定義されてトラップが外れた場合に
    // 備え、最初の約60秒だけ同一性ポーリングで追従する
    var checks = 0;
    var iv = setInterval(function () {
      checks++;
      var cur = safe(function () { return window.PIXI; }, null);
      if (cur && cur !== stored) { stored = cur; patchPixi(cur); }
      if (checks > 300) clearInterval(iv);
    }, 200);
  }
  installPixiCapture();

  // window 配下を深さ・件数・時間に上限を付けて走査し、
  // 「stage を持つオブジェクト」「renderer」「親なし Container ルート」を探す。
  var SKIP_KEYS = {
    window: 1, self: 1, top: 1, parent: 1, frames: 1, document: 1,
    navigator: 1, location: 1, history: 1, localStorage: 1,
    sessionStorage: 1, customElements: 1, external: 1, chrome: 1,
    __scProbe: 1, parent_: 1,
  };
  var PROBE_KEYS = ['stage', 'renderer', '_renderer', 'app', 'application',
    'game', 'scene', 'currentScene', '_scene', 'view'];

  function scanGlobals() {
    var started = wallNow();
    var visited = new WeakSet();
    var candidates = [];
    var seenCandidateObjs = new WeakSet();
    var visitedCount = 0;
    var stack = [{ obj: window, path: 'window', depth: 0 }];

    function addCandidate(kind, path, obj) {
      if (seenCandidateObjs.has(obj)) return;
      seenCandidateObjs.add(obj);
      var st = stageOf(obj);
      var item = { kind: kind, path: path, ctor: ctorName(obj) };
      if (st) item.stageChildren = st.children.length;
      if (looksLikeRenderer(obj)) {
        var v = viewOf(obj);
        item.viewIsDomCanvas = safe(function () { return document.contains(v); }, false);
        item.viewSize = v ? { width: v.width, height: v.height } : null;
      }
      candidates.push(item);
    }

    while (stack.length) {
      if (visitedCount > 30000 || wallNow() - started > 2500) break;
      var cur = stack.pop();
      var obj = cur.obj;
      if (!obj || typeof obj !== 'object') continue;
      if (obj !== window && isWindowLike(obj)) continue; // 他オリジンの frame 等
      if (visited.has(obj)) continue;
      visited.add(obj);
      visitedCount++;

      if (obj !== window) {
        if (stageOf(obj)) addCandidate('has-stage', cur.path, obj);
        else if (looksLikeRenderer(obj)) addCandidate('renderer', cur.path, obj);
        else if (looksLikeContainer(obj) && (obj.parent == null) && obj.children.length > 0) {
          addCandidate('root-container', cur.path, obj);
        }
      }
      if (cur.depth >= 5) continue;

      var keys = safe(function () { return Object.keys(obj); }, []);
      // 列挙できないプロパティに stage 等が隠れている場合に備えた決め打ちキー
      PROBE_KEYS.forEach(function (k) {
        if (keys.indexOf(k) === -1 && safe(function () { return k in obj; }, false)) keys.push(k);
      });
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        if (SKIP_KEYS[key]) continue;
        if (key === 'children' || key === 'parent') continue; // 表示ツリー方向はダンプで追う
        var val;
        try { val = obj[key]; } catch (e) { continue; } // getter が投げるものは追わない
        if (!val || typeof val !== 'object') continue;
        if (typeof Node !== 'undefined' && val instanceof Node) continue; // DOM は追わない
        if (val === window) continue;
        if (isWindowLike(val)) continue; // iframe の Window (cross-origin 含む) は触らない
        stack.push({ obj: val, path: cur.path + '.' + key, depth: cur.depth + 1 });
      }
    }
    return {
      candidates: candidates.slice(0, 50),
      visited: visitedCount,
      elapsedMs: wallNow() - started,
      truncated: visitedCount > 30000 || (wallNow() - started > 2500),
    };
  }

  // ------------------------------------------------------- stage ダンプ
  function textureInfo(tex) {
    if (!tex || typeof tex !== 'object') return null;
    var out = {};
    var ids = safe(function () { return tex.textureCacheIds; }, null);
    if (Array.isArray(ids) && ids.length) out.textureCacheIds = ids.map(String);
    var label = safe(function () { return tex.label || tex.name; }, null);
    if (typeof label === 'string' && label) out.label = label;
    var frame = safe(function () { return tex.frame; }, null);
    if (frame) out.frame = { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
    var bt = safe(function () { return tex.baseTexture || tex.source; }, null);
    if (bt && typeof bt === 'object') {
      var b = {};
      var bids = safe(function () { return bt.textureCacheIds; }, null);
      if (Array.isArray(bids) && bids.length) b.textureCacheIds = bids.map(String);
      var blabel = safe(function () { return bt.label; }, null);
      if (typeof blabel === 'string' && blabel) b.label = blabel;
      var src = safe(function () {
        var r = bt.resource;
        if (!r) return null;
        if (typeof r.url === 'string') return r.url;
        var s = r.source || r;
        return s && typeof s.src === 'string' ? s.src : null;
      }, null);
      if (src) b.src = trunc(src, 300);
      if (Object.keys(b).length) out.base = b;
    }
    return Object.keys(out).length ? out : { unknown: true };
  }

  function pickText(node) {
    var t = safe(function () { return node.text; }, undefined);
    if (typeof t === 'string' || typeof t === 'number') return { text: String(t), via: 'text' };
    t = safe(function () { return node._text; }, undefined);
    if (typeof t === 'string' || typeof t === 'number') return { text: String(t), via: '_text' };
    return null;
  }

  function serializeStage(root, scanPath) {
    var stats = {
      nodes: 0, byCtor: {}, textNodes: [], interactives: [],
      textureIds: new Map(), spine: [], eventVocab: new Map(),
    };
    var MAX_NODES = 6000;

    function walk(node, pathStr, depth) {
      if (!node || typeof node !== 'object' || stats.nodes >= MAX_NODES) return null;
      stats.nodes++;
      var ctor = ctorName(node) || '(unknown)';
      stats.byCtor[ctor] = (stats.byCtor[ctor] || 0) + 1;

      var out = { path: pathStr, ctor: ctor };
      var name = safe(function () { return node.name; }, null);
      if (typeof name === 'string' && name) out.name = name;

      ['x', 'y'].forEach(function (k) {
        var v = safe(function () { return node[k]; }, null);
        if (typeof v === 'number') out[k] = round2(v);
      });
      ['visible', 'renderable'].forEach(function (k) {
        var v = safe(function () { return node[k]; }, null);
        if (typeof v === 'boolean') out[k] = v;
      });
      var alpha = safe(function () { return node.alpha; }, null);
      if (typeof alpha === 'number') out.alpha = round2(alpha);

      var interactive = safe(function () {
        return node.interactive !== undefined ? node.interactive
          : (node.eventMode !== undefined ? node.eventMode : undefined);
      }, undefined);
      if (interactive !== undefined) out.interactive = interactive;

      var events = safe(function () {
        return typeof node.eventNames === 'function' ? node.eventNames() : null;
      }, null);
      if (Array.isArray(events) && events.length) {
        out.events = events.map(String).slice(0, 20);
        events.forEach(function (e) {
          var k = String(e);
          stats.eventVocab.set(k, (stats.eventVocab.get(k) || 0) + 1);
        });
      }

      var gp = safe(function () {
        return typeof node.getGlobalPosition === 'function' ? node.getGlobalPosition() : null;
      }, null);
      if (gp) out.global = { x: round2(gp.x), y: round2(gp.y) };

      var bounds = safe(function () {
        return typeof node.getBounds === 'function' ? node.getBounds() : null;
      }, null);
      if (bounds) {
        out.bounds = { x: round2(bounds.x), y: round2(bounds.y),
          width: round2(bounds.width), height: round2(bounds.height) };
      }

      var t = pickText(node);
      if (t && t.text !== '') {
        out.text = trunc(t.text, 200);
        out.textVia = t.via;
        stats.textNodes.push({ path: pathStr, ctor: ctor, text: trunc(t.text, 200),
          global: out.global || null, bounds: out.bounds || null });
      }

      var tex = safe(function () { return node.texture || node._texture; }, null);
      var ti = textureInfo(tex);
      if (ti) {
        out.texture = ti;
        var allIds = (ti.textureCacheIds || []).concat(
          ti.base && ti.base.textureCacheIds ? ti.base.textureCacheIds : []);
        allIds.forEach(function (id) {
          stats.textureIds.set(id, (stats.textureIds.get(id) || 0) + 1);
        });
        if (ti.base && ti.base.src) {
          var key = 'src:' + ti.base.src;
          stats.textureIds.set(key, (stats.textureIds.get(key) || 0) + 1);
        }
      }

      var spineName = safe(function () {
        if (node.spineData && node.spineData.name) return node.spineData.name;
        if (node.skeleton && node.skeleton.data && node.skeleton.data.name) return node.skeleton.data.name;
        return null;
      }, null);
      if (spineName) { out.spine = String(spineName); stats.spine.push({ path: pathStr, name: String(spineName) }); }

      if (interactive === true || (Array.isArray(events) && events.length)) {
        stats.interactives.push({ path: pathStr, ctor: ctor, name: out.name || null,
          text: out.text || null, events: out.events || [],
          global: out.global || null, bounds: out.bounds || null });
      }

      var children = safe(function () { return node.children; }, null);
      if (Array.isArray(children) && children.length && depth < 40) {
        out.children = [];
        for (var i = 0; i < children.length; i++) {
          var c = walk(children[i], pathStr + '/' + i, depth + 1);
          if (c) out.children.push(c);
          if (stats.nodes >= MAX_NODES) break;
        }
      }
      return out;
    }

    var tree = walk(root, scanPath || 'stage', 0);
    return { tree: tree, stats: stats };
  }

  function classifyTextureIds(ids) {
    var semantic = 0, hashed = 0, other = 0;
    ids.forEach(function (id) {
      if (id.indexOf('src:') === 0) { semantic++; return; }
      // 拡張子や区切りで割ったトークン単位で見る ("a1b2….png" の本体も拾う)
      var tokens = id.split('/').pop().split(/[._\- ]+/);
      var hasHashToken = tokens.some(function (t) {
        return /^[0-9a-f]{10,}$/i.test(t) && /[0-9]/.test(t) && /[a-f]/i.test(t);
      });
      if (hasHashToken) hashed++;
      else if (/[a-z]{3,}/i.test(id)) semantic++;
      else other++;
    });
    return { semantic: semantic, hashed: hashed, other: other };
  }

  // ------------------------------------------------------------- 本体API
  // scanGlobals は候補の「パス文字列」までしか返さないため、ダンプ時は
  // パスを辿って実オブジェクトを取り直す。
  function resolvePath(path) {
    if (!path || path === 'window') return window;
    var parts = path.split('.');
    var cur = window;
    for (var i = 1; i < parts.length; i++) {
      if (cur == null) return null;
      try { cur = cur[parts[i]]; } catch (e) { return null; }
    }
    return cur || null;
  }

  function dumpStage() {
    var results = [];
    var seenStages = [];
    // render フックで捕まえた描画ルートが本命 (複数ルート時は最大の木を選ぶ)
    var pickedRoot = pickRoot();
    if (pickedRoot) {
      var dc = serializeStage(pickedRoot, '(render-hook root)');
      results.push({ candidatePath: 'render-hook', kind: 'render-hook',
        stats: summarizeStats(dc.stats), tree: dc.tree });
      seenStages.push(pickedRoot);
    }
    var scan = scanGlobals();
    scan.candidates.forEach(function (c) {
      var obj = resolvePath(c.path);
      if (!obj) return;
      var st = stageOf(obj) || (looksLikeContainer(obj) && c.kind === 'root-container' ? obj : null);
      if (!st) return;
      if (seenStages.indexOf(st) !== -1) return;
      seenStages.push(st);
      var d = serializeStage(st, c.path + '.stage');
      results.push({ candidatePath: c.path, kind: c.kind, stats: summarizeStats(d.stats), tree: d.tree });
    });
    var dump = {
      at: nowIso(), href: safe(function () { return location.href; }, null),
      capture: { hookMethod: state.pixi.hookMethod, trapInstalled: state.pixi.trapInstalled,
        patched: state.pixi.patched.slice(), renderCalls: state.pixi.renderCalls,
        distinctRoots: state.pixi.roots.length,
        rootHistory: state.pixi.roots.map(function (r) {
          return { firstAt: r.firstAt, lastAt: r.lastAt, calls: r.calls,
            children: safe(function () { return r.root.children.length; }, null) };
        }) },
      scan: { visited: scan.visited, elapsedMs: scan.elapsedMs, truncated: scan.truncated,
        candidates: scan.candidates },
      stages: results,
    };
    state.lastDump = dump;
    log('stage dump:', results.length ? results.map(function (r) {
      return r.candidatePath + ' nodes=' + r.stats.nodes + ' texts=' + r.stats.textNodes.length;
    }).join(' / ') : 'stage not found');
    return dump;
  }

  function summarizeStats(stats) {
    var texIds = Array.from(stats.textureIds.entries())
      .sort(function (a, b) { return b[1] - a[1]; });
    return {
      nodes: stats.nodes,
      byCtor: stats.byCtor,
      textNodes: stats.textNodes.slice(0, 300),
      textCount: stats.textNodes.length,
      interactives: stats.interactives.slice(0, 300),
      interactiveCount: stats.interactives.length,
      textures: {
        unique: stats.textureIds.size,
        top: texIds.slice(0, 80).map(function (e) { return { id: e[0], count: e[1] }; }),
        classification: classifyTextureIds(texIds.map(function (e) { return e[0]; })),
      },
      spine: stats.spine.slice(0, 50),
      eventVocab: Array.from(stats.eventVocab.entries())
        .sort(function (a, b) { return b[1] - a[1]; }).slice(0, 40)
        .map(function (e) { return { name: e[0], count: e[1] }; }),
    };
  }

  // 複数の描画ルートが交互に来る画面 (サブ renderer 等) では、最後に描かれた
  // 小さいルートではなく、最もノード数の多いルートを本命として選ぶ。
  function countNodes(root) {
    var n = 0;
    var stack = [root];
    while (stack.length && n < 30000) {
      var cur = stack.pop();
      if (!cur || typeof cur !== 'object') continue;
      n++;
      var ch = safe(function () { return cur.children; }, null);
      if (Array.isArray(ch)) {
        for (var i = 0; i < ch.length; i++) stack.push(ch[i]);
      }
    }
    return n;
  }
  function pickRoot() {
    var roots = state.pixi.roots;
    if (!roots.length) return state.pixi.lastRoot;
    var best = state.pixi.lastRoot, bestCount = -1;
    roots.forEach(function (r) {
      var c = countNodes(r.root);
      if (c > bestCount) { bestCount = c; best = r.root; }
    });
    return best;
  }

  // ------------------------------------------------ Phase 2: スナップショット
  // normalize.mjs と同じ正規化をページ内で行う。識別規則は実機で確定した
  // 優先順位: name > サブツリーのテキスト > テクスチャ frame 名 (+アトラス矩形)。
  var STANDARD_EVENTS = { touchstart: 1, touchmove: 1, touchend: 1,
    touchendoutside: 1, tap: 1, click: 1, mousedown: 1, mousemove: 1,
    mouseup: 1, mouseover: 1, mouseout: 1, pointerdown: 1, pointermove: 1,
    pointerup: 1, pointertap: 1, longPress: 1, longPressAndFlick: 1,
    removed: 1, added: 1, enter: 1, exit: 1, endUpdate: 1, endText: 1 };

  function centerOfBounds(b) {
    if (!b) return null;
    return { x: Math.round((b.x + b.width / 2) * 10) / 10,
      y: Math.round((b.y + b.height / 2) * 10) / 10 };
  }
  function texKeyOf(tex) {
    if (!tex) return null;
    var ids = (tex.textureCacheIds || []).filter(function (id) {
      return id.indexOf('/assets/') !== 0;
    });
    var main = ids[0] || (tex.base && tex.base.textureCacheIds ? tex.base.textureCacheIds[0] : null);
    if (!main) return null;
    return tex.frame ? main + '@' + tex.frame.x + ',' + tex.frame.y + ',' +
      tex.frame.width + 'x' + tex.frame.height : main;
  }
  function subtreeTextsOf(node, acc) {
    if (node.text) acc.push(node.text);
    (node.children || []).forEach(function (c) { subtreeTextsOf(c, acc); });
    return acc;
  }
  // ボタン検出は2段構え (v0.4.1)。画面によって enza の UI 部品が
  // 'tap' を持たず touchend 等だけの場合や、無名のタップ対象がある。
  //   buttons:    tap / pointertap / click を持ち、名前のあるもの (確実)
  //   candidates: それ以外 (touchend / select / decide / press、または
  //               interactive=true、または無名)。理由つきで保持する
  //   excluded:   タップ系なのに拾えなかったもの (不可視チェーン / bounds 0)
  var TAP_STRONG = { tap: 1, pointertap: 1, click: 1 };
  var TAP_WEAK = { touchend: 1, select: 1, decide: 1, press: 1, push: 1 };
  function normalizeLiveTree(tree, sceneW, sceneH) {
    var texts = [], images = [], raw = [], semanticEvents = [], excluded = [];
    function walk(node, ancestorsVisible) {
      var visible = ancestorsVisible && node.visible !== false && node.renderable !== false;
      var events = node.events || [];
      var semantic = events.filter(function (e) { return !STANDARD_EVENTS[e]; });
      if (visible && node.text) {
        texts.push({ text: node.text, path: node.path,
          center: centerOfBounds(node.bounds), bounds: node.bounds || null });
      }
      if (visible && node.texture) {
        var imgFile = imageFileOfInfo(node.texture);
        if (imgFile) {
          images.push({ file: imgFile, key: texKeyOf(node.texture),
            path: node.path, center: centerOfBounds(node.bounds),
            bounds: node.bounds || null });
        }
      }
      if (semantic.length) {
        semanticEvents.push({ path: node.path, name: node.name || null, events: semantic });
      }
      var strong = events.some(function (e) { return TAP_STRONG[e]; });
      var weak = events.some(function (e) { return TAP_WEAK[e]; }) || node.interactive === true;
      if (strong || weak) {
        var entry = { name: node.name || null, path: node.path,
          center: centerOfBounds(node.bounds), bounds: node.bounds || null,
          labels: subtreeTextsOf(node, []), texture: texKeyOf(node.texture),
          tier: strong ? 'strong' : 'weak',
          via: events.filter(function (e) { return TAP_STRONG[e] || TAP_WEAK[e]; })
            .concat(node.interactive === true ? ['interactive'] : []) };
        if (!visible) {
          if (excluded.length < 20) excluded.push({ path: node.path, name: entry.name, events: events, reason: 'invisible-chain' });
        } else if (!node.bounds || !(node.bounds.width > 0)) {
          if (excluded.length < 20) excluded.push({ path: node.path, name: entry.name, events: events, reason: 'zero-bounds' });
        } else {
          raw.push(entry);
        }
      }
      (node.children || []).forEach(function (c) { walk(c, visible); });
    }
    walk(tree, true);
    // 後処理 (v0.5.1): 実データで見つかった3パターンを捌く
    //  1. 無名でも strong (tap あり) は本物のボタン → buttons に昇格し、
    //     参照用の id (名前 / tex:<フレーム名> / path:<パス>) を付ける
    //  2. 画面の7割以上を覆う全面タップキャッチャは buttons に入れず
    //     backgrounds に分離する (ラベルに全テキストを含むので tapText を毒する)
    //  3. 同位置・同サイズの重複 (親 strong の内側の weak ヒットエリア等) は
    //     名前あり > strong > 浅い方 を残して dedupe する
    var sceneArea = (sceneW || 1136) * (sceneH || 640);
    var backgrounds = [];
    var rest = [];
    raw.forEach(function (e) {
      if (e.bounds.width * e.bounds.height >= sceneArea * 0.7) {
        backgrounds.push({ name: e.name, path: e.path, bounds: e.bounds, tier: e.tier });
      } else { rest.push(e); }
    });
    rest.sort(function (a, b) {
      return ((b.name ? 1 : 0) - (a.name ? 1 : 0)) ||
        ((b.tier === 'strong' ? 1 : 0) - (a.tier === 'strong' ? 1 : 0)) ||
        (a.path.split('/').length - b.path.split('/').length);
    });
    var kept = [], dupes = 0;
    rest.forEach(function (e) {
      var dup = kept.some(function (k) {
        return Math.abs(k.center.x - e.center.x) <= 3 &&
          Math.abs(k.center.y - e.center.y) <= 3 &&
          Math.abs(k.bounds.width - e.bounds.width) <= Math.max(4, e.bounds.width * 0.15);
      });
      if (dup) { dupes++; } else { kept.push(e); }
    });
    kept.forEach(function (e) {
      e.id = e.name || (e.texture ? 'tex:' + e.texture.split('@')[0] : 'path:' + e.path);
    });
    var buttons = kept.filter(function (e) { return e.tier === 'strong'; });
    var candidates = kept.filter(function (e) { return e.tier === 'weak'; });
    return { texts: texts, images: images, buttons: buttons, candidates: candidates,
      backgrounds: backgrounds, dupes: dupes,
      semanticEvents: semanticEvents, excluded: excluded,
      tappableUnnamed: candidates.length,
      counts: { texts: texts.length, images: images.length, buttons: buttons.length,
        candidates: candidates.length, backgrounds: backgrounds.length,
        semanticEventNodes: semanticEvents.length } };
  }

  function findGameCanvas() {
    var v = safe(function () {
      return state.pixi.renderer && state.pixi.renderer.view;
    }, null);
    if (isCanvasEl(v)) return v;
    var best = null, bestArea = -1;
    state.canvasRecords.forEach(function (rec) {
      var hasGl = rec.contexts.some(function (c) {
        return c.type === 'webgl' || c.type === 'webgl2';
      });
      if (!hasGl) return;
      var area = rec.el.width * rec.el.height;
      if (area > bestArea) { bestArea = area; best = rec.el; }
    });
    return best;
  }

  function snapshotNow() { return buildSnapshot(false); }
  // スナップショットにシリアライズ済みツリー (snap.tree) も含めた版。
  // ツリーは大きいので、必要なときだけこちらを使う。
  function snapshotWithTree() { return buildSnapshot(true); }
  function buildSnapshot(withTree) {
    var root = pickRoot();
    if (!root) return null;
    var d = serializeStage(root, '(render-hook root)');
    var canvas0 = findGameCanvas();
    var snap = normalizeLiveTree(d.tree,
      canvas0 ? canvas0.width : 1136, canvas0 ? canvas0.height : 640);
    snap.diagnostics = {
      roots: state.pixi.roots.map(function (r) {
        return { children: safe(function () { return r.root.children.length; }, null),
          nodes: countNodes(r.root), calls: r.calls, lastAt: r.lastAt,
          picked: r.root === root };
      }),
      eventVocab: Array.from(d.stats.eventVocab.entries())
        .sort(function (a, b) { return b[1] - a[1]; }).slice(0, 40)
        .map(function (e) { return { name: e[0], count: e[1] }; }),
      excluded: snap.excluded,
    };
    var canvas = findGameCanvas();
    snap.scene = { path: safe(function () { return location.pathname; }, null),
      href: safe(function () { return location.href; }, null), capturedAt: nowIso(),
      nodes: d.stats.nodes };
    snap.coordinate = null;
    if (canvas) {
      var rect = safe(function () { return canvas.getBoundingClientRect(); }, null);
      if (rect) {
        snap.coordinate = {
          logical: { width: canvas.width, height: canvas.height },
          cssRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          scaleX: rect.width / canvas.width, scaleY: rect.height / canvas.height,
        };
      }
    }
    if (withTree) snap.tree = d.tree;
    state.lastSnapshot = snap;
    return snap;
  }
  function snapSig(snap) {
    if (!snap) return '';
    return snap.buttons.map(function (b) { return b.name; }).join('|') + '#' +
      snap.texts.map(function (t) { return t.text; }).join('|');
  }

  // ------------------------------------------------ ポップアップ UI (v0.5.0)
  // ページ内オーバーレイは廃止し、window.open の別ウィンドウに UI を出す。
  // ポップアップはゲームと同じオリジン (about:blank) なので、このスクリプト
  // から直接 DOM を構築・更新できる。開く操作はポップアップブロッカー対策で
  // パネルのボタン等、ユーザーのクリックから呼ぶのが確実。
  function uiEl(doc, tag, css, text) {
    var e = doc.createElement(tag);
    if (css) e.style.cssText = css;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function clearEl(e) {
    if (!e) return;
    try { e.innerHTML = ''; } catch (err) { /* noop */ }
    if (e.children) { try { e.children.length = 0; } catch (err) { /* noop */ } }
    if (e.childNodes) { try { e.childNodes.length = 0; } catch (err) { /* noop */ } }
  }
  function uiBtn(doc, label, fn) {
    var b = uiEl(doc, 'button',
      'margin:2px;padding:3px 10px;border-radius:4px;border:1px solid #556;' +
      'background:#2c2c3d;color:#eee;cursor:pointer', label);
    b.addEventListener('click', fn);
    return b;
  }
  function isUiOpen() { return !!(state.ui.win && !state.ui.win.closed); }
  function openUI() {
    if (isUiOpen()) {
      try { state.ui.win.focus(); } catch (e) { /* noop */ }
      return state.ui.win;
    }
    var w = null;
    try { w = window.open('', 'sc-probe-ui', 'width=580,height=820,resizable=yes'); }
    catch (e) { pushError('popup', e); }
    if (!w) {
      log('ポップアップが開けませんでした (ブロックされた可能性)。パネルのボタンから開いてください');
      return null;
    }
    state.ui.win = w;
    state.overlay.visible = true;
    try { buildUi(w); } catch (e) { pushError('popup-build', e); }
    refreshUI();
    if (!state.ui.timer) {
      state.ui.timer = safe(function () { return setInterval(refreshUI, 1000); }, null);
    }
    return w;
  }
  function closeUI() {
    if (state.ui.timer) {
      try { clearInterval(state.ui.timer); } catch (e) { /* noop */ }
      state.ui.timer = null;
    }
    if (isUiOpen()) { try { state.ui.win.close(); } catch (e) { /* noop */ } }
    state.ui.win = null;
    state.overlay.visible = false;
  }
  function buildUi(w) {
    var doc = w.document;
    try { doc.title = 'sc-probe UI'; } catch (e) { /* noop */ }
    var body = doc.body;
    body.style.cssText = 'margin:0;background:#191922;color:#eee;font:12px/1.5 sans-serif';
    clearEl(body);
    var root = uiEl(doc, 'div',
      'padding:8px;box-sizing:border-box;height:100vh;display:flex;flex-direction:column');
    var els = {};
    // 固定部: ミラーと操作ボタンはスクロールさせない (v0.13.4)
    var fixedBox = uiEl(doc, 'div', 'flex:none');
    els.fixedBox = fixedBox;
    root.appendChild(fixedBox);
    els.mirror = doc.createElement('canvas');
    els.mirror.width = 548;
    els.mirror.height = 309;
    els.mirror.style.cssText = 'width:100%;background:#000;border:1px solid #445;display:block;cursor:pointer';
    els.mirror.addEventListener('click', function (ev) {
      var rect = els.mirror.getBoundingClientRect();
      if (!rect || !rect.width) return;
      var logical = (state.lastSnapshot && state.lastSnapshot.coordinate &&
        state.lastSnapshot.coordinate.logical) || { width: 1136, height: 640 };
      var lx = (ev.clientX - rect.left) * (logical.width / rect.width);
      var ly = (ev.clientY - rect.top) * (logical.height / rect.height);
      handleMirrorTap(lx, ly);
    });
    fixedBox.appendChild(els.mirror);
    var btnRow = uiEl(doc, 'div', 'margin:6px 0');
    btnRow.appendChild(uiBtn(doc, '今すぐ更新', function () { refreshUI(); }));
    btnRow.appendChild(uiBtn(doc, 'スナップ保存', function () {
      var s = downloadSnapshot();
      els.status.textContent = s ? 'スナップショットを保存しました'
        : 'スナップショットが取れませんでした';
    }));
    btnRow.appendChild(uiBtn(doc, 'ハイライト解除', function () {
      state.overlay.highlight = null;
      state.ui.highlightImagePath = null;
      refreshUI();
    }));
    els.recBtn = uiBtn(doc, '', function () { setRec(!state.ui.rec); });
    btnRow.appendChild(els.recBtn);
    fixedBox.appendChild(btnRow);
    // スクロール部: 固定部以外の UI は全部ここに入れる
    var scrollBox = uiEl(doc, 'div',
      'flex:1;overflow-y:auto;min-height:0;padding-right:2px');
    els.scrollBox = scrollBox;
    root.appendChild(scrollBox);
    els.status = uiEl(doc, 'div', 'white-space:pre-wrap;color:#9fd;margin-bottom:6px',
      'sc-probe UI 初期化中…');
    scrollBox.appendChild(els.status);
    els.listBox = uiEl(doc, 'div', 'margin-top:4px');
    scrollBox.appendChild(els.listBox);
    // tap 実験
    scrollBox.appendChild(uiEl(doc, 'div', 'margin-top:10px;color:#fc9', '■ tap 実験 (列は pointer 固定可)'));
    var tapRow = uiEl(doc, 'div', '');
    els.tapInput = uiEl(doc, 'input', 'width:180px');
    els.tapInput.placeholder = 'ボタン名 (例: noticeButton)';
    tapRow.appendChild(els.tapInput);
    els.tapSel = doc.createElement('select');
    ['pointer', 'touch', 'mouse', 'full'].forEach(function (s) {
      var o = doc.createElement('option');
      o.value = s; o.textContent = s;
      els.tapSel.appendChild(o);
    });
    tapRow.appendChild(els.tapSel);
    tapRow.appendChild(uiBtn(doc, 'タップ実験', function () {
      var name = els.tapInput.value;
      if (!name) return;
      tap(name, { seq: els.tapSel.value }).then(function (rep) {
        els.status.textContent = 'tap 結果: ' + name + ' changed=' + rep.changed +
          ' href=' + rep.hrefAfter;
      }, function (e) { els.status.textContent = 'tap 失敗: ' + e.message; });
    }));
    scrollBox.appendChild(tapRow);
    // 部分木クエリ (条件分岐用)
    scrollBox.appendChild(uiEl(doc, 'div', 'margin-top:10px;color:#fc9', '■ 部分木 (rootPath 以下のテキスト / 画像)'));
    var subRow = uiEl(doc, 'div', '');
    els.subInput = uiEl(doc, 'input', 'width:250px');
    els.subInput.placeholder = 'rootPath (例: (render-hook root)/0/0/12)';
    subRow.appendChild(els.subInput);
    subRow.appendChild(uiBtn(doc, 'テキスト取得', function () {
      var p = els.subInput.value;
      if (!p) return;
      els.status.textContent = 'textsUnder:\n' + JSON.stringify(textsUnder(p));
    }));
    subRow.appendChild(uiBtn(doc, '画像取得', function () {
      var p = els.subInput.value;
      if (!p) return;
      els.status.textContent = 'imagesUnder:\n' + JSON.stringify(imagesUnder(p));
    }));
    scrollBox.appendChild(subRow);
    // フロー
    scrollBox.appendChild(uiEl(doc, 'div', 'margin-top:10px;color:#fc9', '■ フロー (シーケンサ)'));
    els.flowArea = uiEl(doc, 'textarea',
      'width:100%;box-sizing:border-box;border-radius:4px;border:1px solid #556;' +
      'background:#111;color:#eee;font:11px monospace');
    els.flowArea.rows = 7;
    els.flowArea.value = JSON.stringify(state.flows.noticeDemo, null, 1);
    scrollBox.appendChild(els.flowArea);
    var flowRow = uiEl(doc, 'div', '');
    function runFromUi(dry) {
      var flow;
      try { flow = JSON.parse(els.flowArea.value); }
      catch (e) { els.status.textContent = 'フロー JSON の解析失敗: ' + e.message; return; }
      els.status.textContent = 'フロー実行中' + (dry ? ' (dry-run)' : '') + '… 停止ボタンか Esc で停止';
      run(flow, { dryRun: dry }).then(function (res) {
        els.status.textContent = 'フロー終了: ' + res.status + ' (' + res.executed +
          ' steps, ' + res.elapsedMs + 'ms)' + (res.error ? '\n' + res.error : '');
      }, function (e) { els.status.textContent = 'フロー失敗: ' + e.message; });
    }
    flowRow.appendChild(uiBtn(doc, 'フロー実行', function () { runFromUi(false); }));
    flowRow.appendChild(uiBtn(doc, 'ドライラン', function () { runFromUi(true); }));
    flowRow.appendChild(uiBtn(doc, '停止', function () {
      els.status.textContent = stopSeq() ? '停止リクエスト送信' : '実行中のフローはありません';
    }));
    scrollBox.appendChild(flowRow);
    // 診断 / JSON
    var det = doc.createElement('details');
    det.appendChild(uiEl(doc, 'summary', 'cursor:pointer;color:#fc9', '診断 (diagnostics)'));
    els.diagPre = uiEl(doc, 'pre', 'white-space:pre-wrap;font:10px monospace;color:#ccc');
    det.appendChild(els.diagPre);
    scrollBox.appendChild(det);
    var det2 = doc.createElement('details');
    det2.appendChild(uiEl(doc, 'summary', 'cursor:pointer;color:#fc9', 'スナップショット JSON'));
    els.jsonPre = uiEl(doc, 'pre', 'white-space:pre-wrap;font:10px monospace;color:#ccc');
    det2.appendChild(els.jsonPre);
    scrollBox.appendChild(det2);
    body.appendChild(root);
    state.ui.els = els;
    updateRecBtn();
  }
  function refreshUI() {
    if (!isUiOpen()) {
      if (state.ui.timer) {
        try { clearInterval(state.ui.timer); } catch (e) { /* noop */ }
        state.ui.timer = null;
      }
      state.overlay.visible = false;
      return;
    }
    var els = state.ui.els;
    if (!els || !els.mirror) return;
    var snap = null;
    try { snap = snapshotNow(); } catch (e) { pushError('ui-snapshot', e); }
    if (!snap) return;
    els.status.textContent = snap.scene.path +
      '  buttons=' + snap.counts.buttons +
      ' cand=' + (snap.counts.candidates || 0) +
      ' texts=' + snap.counts.texts +
      ' ctx=' + (currentContext(snap) || '-') +
      '  ' + new NATIVE_DATE().toLocaleTimeString();
    drawMirror(els, snap);
    buildLists(els, snap);
    if (els.diagPre) {
      els.diagPre.textContent =
        'roots: ' + JSON.stringify(snap.diagnostics.roots) + '\n' +
        'eventVocab: ' + snap.diagnostics.eventVocab.map(function (v) {
          return v.name + '×' + v.count; }).join(', ') + '\n' +
        'excluded: ' + JSON.stringify(snap.diagnostics.excluded);
    }
    if (els.jsonPre) {
      var fullJson = JSON.stringify(snap, null, 1);
      els.jsonPre.textContent = fullJson.slice(0, 20000) +
        (fullJson.length > 20000
          ? '\n…(表示は先頭 20000 字まで。全文は「スナップ保存」ボタンで)' : '');
    }
  }
  function drawMirror(els, snap) {
    var ctx = safe(function () { return els.mirror.getContext('2d'); }, null);
    if (!ctx) return;
    var LW = (snap.coordinate && snap.coordinate.logical && snap.coordinate.logical.width) || 1136;
    var LH = (snap.coordinate && snap.coordinate.logical && snap.coordinate.logical.height) || 640;
    var cw = els.mirror.width;
    var chh = Math.round(cw * LH / LW);
    if (els.mirror.height !== chh) els.mirror.height = chh;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cw, chh);
    var view = findGameCanvas();
    if (view && typeof ctx.drawImage === 'function') {
      // 本体 canvas は preserveDrawingBuffer:true (実測) なので転写できる
      try { ctx.drawImage(view, 0, 0, cw, chh); } catch (e) { /* 失敗時は枠だけ */ }
    }
    var sx = cw / LW, sy = chh / LH;
    ctx.font = '11px monospace';
    function box(b, color, label, dashed, width) {
      if (!b.bounds) return;
      var x = b.bounds.x * sx, y = b.bounds.y * sy;
      ctx.strokeStyle = color;
      ctx.lineWidth = width || 1.5;
      if (dashed && typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 3]);
      ctx.strokeRect(x, y, b.bounds.width * sx, b.bounds.height * sy);
      if (dashed && typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.fillText(label, x + 2, Math.max(10, y - 3));
    }
    snap.buttons.forEach(function (b) {
      var hl = state.overlay.highlight && b.name === state.overlay.highlight;
      box(b, hl ? '#ff00ff' : (b.name === 'button' ? 'orange' : '#00ff80'),
        b.name, false, hl ? 3 : 1.5);
    });
    (snap.candidates || []).forEach(function (b) {
      box(b, 'yellow', b.name || '(cand)', true, 1);
    });
    // 画像リストで選んだ画像の枠 (シアン太枠)
    if (state.ui.highlightImagePath && snap.images) {
      var him = null;
      snap.images.forEach(function (im) {
        if (im.path === state.ui.highlightImagePath) him = im;
      });
      if (him) box(him, '#00e5ff', him.file, false, 3);
    }
  }
  function buildLists(els, snap) {
    var doc = state.ui.win.document;
    clearEl(els.listBox);
    function header(t) {
      els.listBox.appendChild(uiEl(doc, 'div', 'margin-top:8px;color:#fc9', t));
    }
    function row(entry, color) {
      var r = uiEl(doc, 'div',
        'display:flex;justify-content:space-between;align-items:center;' +
        'padding:2px 4px;border-bottom:1px solid #333;cursor:pointer');
      var label = (entry.name || entry.id || '(無名)') +
        (entry.labels && entry.labels.length ? '  [' + entry.labels.join(' / ') + ']' : '') +
        (entry.texture ? '  {' + entry.texture + '}' : '');
      var left = uiEl(doc, 'span', 'color:' + color, label);
      left.addEventListener('click', function () {
        state.overlay.highlight = entry.name || null;
        refreshUI();
      });
      r.appendChild(left);
      var tb = uiBtn(doc, 'tap', function () {
        tap({ x: entry.center.x, y: entry.center.y }, { seq: 'pointer' })
          .then(function () { refreshUI(); },
            function (e) { els.status.textContent = 'tap 失敗: ' + e.message; });
      });
      r.appendChild(tb);
      els.listBox.appendChild(r);
    }
    header('■ buttons (' + snap.buttons.length + ') — 行クリックでハイライト');
    snap.buttons.forEach(function (b) { row(b, '#8f8'); });
    header('■ candidates (' + (snap.candidates || []).length + ')');
    (snap.candidates || []).forEach(function (b) { row(b, '#ff8'); });
    header('■ images (' + (snap.images || []).length + ') — 行クリックで枠表示');
    (snap.images || []).slice(0, 200).forEach(function (im) {
      var r = uiEl(doc, 'div',
        'display:flex;justify-content:space-between;align-items:center;' +
        'padding:2px 4px;border-bottom:1px solid #333;cursor:pointer');
      var isHl = state.ui.highlightImagePath === im.path;
      var label = im.file + (im.bounds
        ? '  (' + im.bounds.width + 'x' + im.bounds.height + ')' : '');
      var left = uiEl(doc, 'span', 'color:' + (isHl ? '#00e5ff' : '#adf'), label);
      left.addEventListener('click', function () {
        // 同じ行をもう一度押すと解除
        state.ui.highlightImagePath =
          state.ui.highlightImagePath === im.path ? null : im.path;
        refreshUI();
      });
      r.appendChild(left);
      els.listBox.appendChild(r);
    });
    header('■ texts (' + snap.texts.length + ')');
    snap.texts.slice(0, 60).forEach(function (t) {
      els.listBox.appendChild(uiEl(doc, 'div',
        'padding:1px 4px;border-bottom:1px solid #2a2a2a;color:#ccc', t.text));
    });
  }
  // ------------------------------------------------ レコーディング (v0.6.0)
  // ミラー上の枠をクリックすると、その tap をフロー JSON にステップとして
  // 追加し、同時にゲーム側へ tap を実行する。枠の外は {tapAt} として記録。
  // REC OFF のときは記録も実行もせず、ハイライトだけする。
  // v0.14.0: REC の既定は OFF。記録時は前の操作 (初回は REC 開始時点)
  // からの経過時間を {sleep} ステップとして tap の直前に差し込む。
  function appendFlowStep(step) {
    var els = state.ui.els;
    if (!els.flowArea) return false;
    var arr = [];
    var txt = (els.flowArea.value || '').trim();
    if (txt) {
      try {
        var parsed = JSON.parse(txt);
        if (Array.isArray(parsed)) { arr = parsed; }
        else { els.flowArea.value = ''; }
      } catch (e) {
        // 壊れた JSON は保持できないので空配列から始める (ステータスで通知)
        if (els.status) els.status.textContent = '注意: フロー JSON が解析できないため初期化して記録します';
        arr = [];
      }
    }
    arr.push(step);
    els.flowArea.value = JSON.stringify(arr, null, 1);
    return true;
  }
  function handleMirrorTap(lx, ly) {
    var snap = state.lastSnapshot;
    if (!snap) { try { snap = snapshotNow(); } catch (e) { /* noop */ } }
    if (!snap) return Promise.resolve(null);
    var pool = (snap.buttons || []).concat(snap.candidates || []);
    var hit = null;
    pool.forEach(function (e) {
      if (!e.bounds) return;
      var b = e.bounds;
      if (lx >= b.x && lx <= b.x + b.width && ly >= b.y && ly <= b.y + b.height) {
        if (!hit) { hit = e; return; }
        var area = b.width * b.height;
        var hitArea = hit.bounds.width * hit.bounds.height;
        // 重なっていたら最小の枠 (最前面の部品) を採る。同面積なら深い方
        if (area < hitArea || (area === hitArea && e.path.length > hit.path.length)) hit = e;
      }
    });
    var els = state.ui.els;
    if (!state.ui.rec) {
      if (hit) {
        state.overlay.highlight = hit.name || hit.id || null;
        if (els.status) {
          els.status.textContent = '選択: ' + (hit.id || hit.path) + ' (REC OFF のため記録しません)';
        }
        refreshUI();
      }
      return Promise.resolve(hit);
    }
    var step = hit ? { tapPath: hit.path }
      : { tapAt: [Math.round(lx), Math.round(ly)] };
    // 前の操作 (初回は REC 開始時点) からの経過時間を wait として
    // tap ステップの直前に記録する
    var tNow = NATIVE_DATE.now();
    var elapsed = state.ui.recLastAt ? tNow - state.ui.recLastAt : 0;
    if (elapsed > 0) appendFlowStep({ sleep: elapsed });
    state.ui.recLastAt = tNow;
    appendFlowStep(step);
    if (hit) state.overlay.highlight = hit.name || hit.id || null;
    var cx = hit ? hit.center.x : lx;
    var cy = hit ? hit.center.y : ly;
    if (els.status) els.status.textContent = '記録: ' + JSON.stringify(step) + ' 実行中…';
    return tap({ x: cx, y: cy }, { seq: 'pointer' }).then(function (rep) {
      if (els.status) {
        els.status.textContent = '記録: ' + JSON.stringify(step) +
          ' 実行完了 changed=' + rep.changed;
      }
      refreshUI();
      return hit;
    }, function (e) {
      if (els.status) els.status.textContent = '記録 tap 失敗: ' + e.message;
      return hit;
    });
  }
  function updateRecBtn() {
    var els = state.ui.els;
    if (els.recBtn) {
      els.recBtn.textContent = state.ui.rec ? '● REC ON (枠クリックで記録+実行)' : '○ REC OFF';
    }
  }
  function setRec(on) {
    state.ui.rec = !!on;
    // REC を ON にした時点を「前の操作」基準にする。これで初回操作の
    // wait はレコーディング開始からの経過時間になり、OFF→ON の後の
    // 操作も初回扱いになる
    if (state.ui.rec) state.ui.recLastAt = NATIVE_DATE.now();
    updateRecBtn();
    return state.ui.rec;
  }

  // 互換: overlay API はポップアップ UI の開閉として扱う
  function setOverlay(show) {
    var want = show === undefined ? !isUiOpen() : !!show;
    if (want) { openUI(); } else { closeUI(); }
    return isUiOpen();
  }
  function refreshOverlay() { refreshUI(); }

  // ------------------------------------------------ Phase 2: tap 実験
  function fireOn(el, ev) {
    try { el.dispatchEvent(ev); } catch (e) { pushError('dispatch:' + ev.type, e); }
  }
  function dispatchTapSeq(canvas, cx, cy, seq) {
    var base = { bubbles: true, cancelable: true, composed: true, view: window,
      clientX: cx, clientY: cy, screenX: cx, screenY: cy, button: 0 };
    function pointer(type) {
      var ev;
      try {
        ev = new PointerEvent(type, Object.assign({}, base,
          { pointerId: 1, pointerType: 'mouse', isPrimary: true,
            buttons: type === 'pointerdown' ? 1 : 0 }));
      } catch (e) {
        ev = new MouseEvent(type.replace('pointer', 'mouse'), base);
      }
      fireOn(canvas, ev);
    }
    function mouse(type) {
      fireOn(canvas, new MouseEvent(type, Object.assign({}, base,
        { buttons: type === 'mousedown' ? 1 : 0 })));
    }
    function touch(type) {
      try {
        var t = new Touch({ identifier: 1, target: canvas, clientX: cx,
          clientY: cy, screenX: cx, screenY: cy, pageX: cx, pageY: cy });
        var isEnd = type === 'touchend' || type === 'touchcancel';
        fireOn(canvas, new TouchEvent(type, { bubbles: true, cancelable: true,
          composed: true, view: window, touches: isEnd ? [] : [t],
          targetTouches: isEnd ? [] : [t], changedTouches: [t] }));
      } catch (e) { pushError('touch:' + type, e); }
    }
    if (seq === 'pointer') { pointer('pointerdown'); pointer('pointerup'); }
    else if (seq === 'touch') { touch('touchstart'); touch('touchend'); }
    else if (seq === 'mouse') { mouse('mousedown'); mouse('mouseup'); mouse('click'); }
    else { // full: 全系統を1回ずつ (二重反応の可能性あり、最終手段)
      pointer('pointerdown'); mouse('mousedown'); touch('touchstart');
      pointer('pointerup'); mouse('mouseup'); touch('touchend'); mouse('click');
    }
  }

  // tap 対象の指定: "名前" / "id" / "path:<パス>" /
  // "名前 path:<パス>" (同名ボタンが複数あるときパスの個体を指定する)。
  // パス自体が "(render-hook root)" のように空白を含むため、区切りは
  // " path:" で探す。
  function parseTapTarget(str) {
    var idx = str.indexOf(' path:');
    if (idx > 0) return { name: str.slice(0, idx), path: str.slice(idx + 6) };
    if (str.indexOf('path:') === 0) return { name: null, path: str.slice(5) };
    return { name: str, path: null };
  }
  function matchButtonIn(snap, targetStr) {
    if (!snap || typeof targetStr !== 'string') return null;
    var want = parseTapTarget(targetStr);
    var pools = [snap.buttons, snap.candidates || []];
    for (var p = 0; p < pools.length; p++) {
      for (var i = 0; i < pools[p].length; i++) {
        var b = pools[p][i];
        if (want.path && b.path !== want.path) continue;
        if (want.name && b.name !== want.name && b.id !== want.name) continue;
        return b;
      }
    }
    return null;
  }

  // target: ボタン指定 (文字列) または論理座標 {x, y}。手動呼び出し専用。
  function tap(target, opts) {
    opts = opts || {};
    var seq = opts.seq || 'pointer';
    var snap = snapshotNow();
    if (!snap) return Promise.reject(new Error('stage 未捕捉 (render フック待ち)'));
    var canvas = findGameCanvas();
    if (!canvas) return Promise.reject(new Error('ゲーム canvas が特定できない'));
    var lx, ly, label;
    if (typeof target === 'string') {
      var hitBtn = matchButtonIn(snap, target);
      if (!hitBtn) {
        return Promise.reject(new Error('ボタンが見つからない: ' + target +
          ' / 候補: ' + snap.buttons.map(function (b) { return b.name; }).join(', ')));
      }
      lx = hitBtn.center.x; ly = hitBtn.center.y;
      label = target;
    } else if (target && typeof target.x === 'number') {
      lx = target.x; ly = target.y; label = '(' + lx + ',' + ly + ')';
    } else {
      return Promise.reject(new Error('target はボタン名か {x, y} で指定してください'));
    }
    var rect = canvas.getBoundingClientRect();
    var cx = (rect.left !== undefined ? rect.left : rect.x) + lx * (rect.width / canvas.width);
    var cy = (rect.top !== undefined ? rect.top : rect.y) + ly * (rect.height / canvas.height);
    var before = { href: location.href, sig: snapSig(snap) };
    dispatchTapSeq(canvas, cx, cy, seq);
    log('tap experiment:', label, 'seq=' + seq,
      'client=(' + cx.toFixed(1) + ',' + cy.toFixed(1) + ')');
    return new Promise(function (resolve) {
      setTimeout(function () {
        var after = null;
        try { after = snapshotNow(); } catch (e) { pushError('tap:after', e); }
        var rep = {
          target: label, seq: seq,
          client: { x: Math.round(cx * 10) / 10, y: Math.round(cy * 10) / 10 },
          hrefBefore: before.href, hrefAfter: location.href,
          changed: after ? (before.href !== location.href || before.sig !== snapSig(after)) : null,
          textsAfter: after ? after.texts.slice(0, 10).map(function (t) { return t.text; }) : [],
        };
        log('tap result:', JSON.stringify(rep));
        resolve(rep);
      }, opts.wait || 700);
    });
  }

  // ------------------------------------------------ Phase 3: シーケンサ
  // ステップ仕様 (JSON 配列):
  //   {tap: 'ボタン名'}        出現を待って中心を pointer tap
  //   {tapText: '文字列'}      ラベルに文字列を含むボタン (無ければ同文字列のテキスト) を tap
  //   {tapAt: [x, y]}          論理座標を直接 tap
  //   {waitButton: '名前', timeout?: ms}   {waitText: '文字列'}  {waitPath: '/home'}
  //   {waitGone: '名前'}       消えるまで待つ
  //   {sleep: ms}              {log: 'メモ'}
  //   {tapImage: 'ファイル名'}  その画像の 0 番目の中心を tap (出現待ちあり)
  //   {if: {button:'名前'} | {text:'文字列'} | {textUnder:[root,文字列?]} |
  //        {imageUnder:[root,ファイル名]} | {image:'ファイル名'} |
  //        {context:'画面名'} | {hasContext:'画面名'} | {path:'/x'},
  //        then: [...], else: [...]}
  //   textUnder は [root] だけでも書け、その場合はテキストの存在判定になる
  //   {waitContext: '画面名'}  (画面定義は __scProbe.contexts で事前に登録)
  //   {tool: '名前', args?: 任意}  __scProbe.tools に登録した関数を実行
  //                                (Promise は完了待ち。dryRun では実行しない)
  //   {repeat: n, do: [...]}
  // 停止: __scProbe.stop() / パネルの停止ボタン / Esc。上限: maxSteps (既定200)、
  // 各 wait の timeout (既定10秒)。dryRun では tap を送らずログだけ出す。
  var SEQSTOP = { seqStop: true };

  function seqLog(msg) {
    state.seq.log.push({ at: nowIso(), msg: msg });
    log('seq:', msg);
    var st = safe(function () { return document.getElementById('sc-probe-status'); }, null);
    if (st) st.textContent = 'SEQ: ' + msg;
  }
  function sleepCancellable(ms) {
    return new Promise(function (resolve) {
      var started = wallNow();
      (function tick() {
        if (state.seq.stopRequested || wallNow() - started >= ms) return resolve();
        setTimeout(tick, Math.min(50, ms));
      })();
    });
  }
  function seqWaitFor(desc, condFn, timeout) {
    var started = wallNow();
    var limit = timeout || 10000;
    function attempt() {
      if (state.seq.stopRequested) return Promise.reject(SEQSTOP);
      var v = null;
      try { v = condFn(snapshotNow()); } catch (e) { /* 遷移中の木は壊れ得る */ }
      if (v) return Promise.resolve(v);
      if (wallNow() - started >= limit) {
        var err = new Error('timeout: ' + desc);
        err.seqTimeout = true;
        return Promise.reject(err);
      }
      return sleepCancellable(Math.min(state.seq.pollMs, limit))
        .then(function () {
          if (state.seq.stopRequested) throw SEQSTOP;
          return attempt();
        });
    }
    return attempt();
  }
  function condButton(name) {
    // "名前 path:<パス>" 形式も受ける (matchButtonIn)。buttons の次に
    // candidates も探す (tapPath と同じプール)。
    return function (snap) { return matchButtonIn(snap, name); };
  }
  function condText(sub) {
    return function (snap) {
      if (!snap) return null;
      for (var i = 0; i < snap.texts.length; i++) {
        if (snap.texts[i].text.indexOf(sub) !== -1) return snap.texts[i];
      }
      return null;
    };
  }
  function condImage(name) {
    // スナップショットの images からファイル名が一致 (完全一致 or 部分一致)
    // する最初の1件を返す。DFS 順 = snap.images の並び順。
    return function (snap) {
      if (!snap || !snap.images) return null;
      for (var i = 0; i < snap.images.length; i++) {
        var f = snap.images[i].file;
        if (f === name || f.indexOf(name) !== -1) return snap.images[i];
      }
      return null;
    };
  }
  // その条件が context 参照として評価されるか (evalCond の分岐順で
  // context より前に来るキーがある条件はそちらで評価される)
  function condUsesContext(cond) {
    return !!(cond && cond.context && !cond.button && !cond.text &&
      !cond.textUnder && !cond.imageUnder && !cond.image);
  }
  // その条件が hasContext 参照として評価されるか (context 参照より
  // 後、path より前に判定される)
  function condUsesHasContext(cond) {
    return !!(cond && cond.hasContext && !cond.button && !cond.text &&
      !cond.textUnder && !cond.imageUnder && !cond.image && !cond.context);
  }
  // 定義が二相評価の後半 (参照側) で評価されるべきか
  function defUsesPhase2(def) {
    return !!(def && Array.isArray(def.conditions) &&
      def.conditions.some(function (c) {
        return condUsesContext(c) || condUsesHasContext(c);
      }));
  }
  // ctxName を「現在の context」として固定して条件を評価する。
  // context 参照の解決に再帰を使わないための内部版。
  function evalCondC(cond, snap, ctxName) {
    if (!cond) return false;
    if (cond.button) return !!condButton(cond.button)(snap);
    if (cond.text) return !!condText(cond.text)(snap);
    if (cond.textUnder) return hasTextUnder(cond.textUnder[0], cond.textUnder[1]);
    if (cond.imageUnder) return hasImageUnder(cond.imageUnder[0], cond.imageUnder[1]);
    if (cond.image) return !!condImage(cond.image)(snap);
    if (cond.context) return ctxName === cond.context;
    if (cond.hasContext) return defMatchesByName(cond.hasContext, snap, ctxName);
    if (cond.path) return location.pathname.indexOf(cond.path) !== -1;
    return false;
  }
  function evalCond(cond, snap) {
    if (condUsesContext(cond)) return currentContext(snap) === cond.context;
    if (condUsesHasContext(cond)) {
      return defMatchesByName(cond.hasContext, snap, baseContextName(snap));
    }
    return evalCondC(cond, snap, null);
  }
  // 条件配列をまとめて評価する公開 API (__scAuto 等から使う)。
  // 全ての条件が満たされれば true。空配列は true (context 定義と同じ)。
  // 意味は if ステップ / context 定義の conditions と完全に同じ
  // ({context} や {hasContext} も使える)。評価で例外が出た条件は
  // 未達として扱う。第2引数 snap を渡せばそのスナップショットで評価し、
  // 省略すればその場で1枚取る。
  function evalConditions(conditions, snap) {
    if (!Array.isArray(conditions)) return false;
    var s = snap || null;
    if (!s) {
      try { s = snapshotNow(); } catch (e) { s = null; }
    }
    for (var i = 0; i < conditions.length; i++) {
      var ok = false;
      try { ok = evalCond(conditions[i], s); } catch (e) { ok = false; }
      if (!ok) return false;
    }
    return true;
  }
  // 名前で引いた定義の conditions が全て満たされているか。
  // {context: 'X'} が「X が現在の context か」なのに対し、
  // {hasContext: 'X'} は「X の conditions が true か」
  // (priority で負けていてもよい)。循環参照は false として打ち切る。
  var ctxEvalStack = [];
  function defMatchesByName(name, snap, ctxName) {
    var def = null;
    for (var i = 0; i < state.contexts.length; i++) {
      if (state.contexts[i] && state.contexts[i].name === name) {
        def = state.contexts[i];
        break;
      }
    }
    if (!def) return false;
    if (ctxEvalStack.indexOf(name) !== -1) return false;
    ctxEvalStack.push(name);
    try { return contextMatches(def, snap, ctxName); }
    finally { ctxEvalStack.pop(); }
  }
  // context 参照を含まない定義だけで決まる「素の画面」の名前
  function baseContextName(snap) {
    var s = snap;
    if (!s) { try { s = snapshotNow(); } catch (e) { s = null; } }
    var hits = state.contexts.filter(function (d) {
      return !defUsesPhase2(d) && contextMatches(d, s, null);
    });
    hits.sort(function (a, b) { return (b.priority || 0) - (a.priority || 0); });
    return hits.length ? hits[0].name : null;
  }
  // ------------------------------------------------ 画面判定 (getContext)
  // state.contexts = [{name, conditions: [...], priority}] を事前に定義
  // しておく。conditions は if と同じ条件オブジェクトの配列で、全てを
  // 満たした定義がマッチする。複数マッチしたら priority が最大のものを
  // 現在の画面 (context) とする (同点は定義順で先勝ち)。conditions が
  // 空配列の定義は常時マッチするので、低 priority で置けば受け皿になる。
  //
  // conditions の中に {context: '他画面名'} も書ける (v0.13.1 で正式化)。
  // 評価は二相: まず context 参照を含まない定義だけで「素の画面」を
  // 決め、次に context 参照を含む定義を、その素の画面への参照として
  // 評価する。最終的な勝者は両相のマッチ全体から priority で選ぶ。
  // そのため自己参照 ({context: 自分自身}) は常に false になり、
  // 参照先がまた context 参照を含む定義 (チェーン) は解決されない。
  // {hasContext: '他画面名'} は「その定義の conditions が true か」で、
  // 勝者でなくてもよい (v0.13.2)。定義内でも if でも使え、
  // 参照先の context 参照は素の画面に対して解決される。循環は false。
  function contextMatches(def, snap, ctxName) {
    if (!def || typeof def.name !== 'string' || !def.name) return false;
    var conds = Array.isArray(def.conditions) ? def.conditions : [];
    for (var i = 0; i < conds.length; i++) {
      // 条件の評価で例外が出たら「満たさない」として扱う (定義ミスで
      // 画面判定全体が落ちないように)
      var ok = false;
      try { ok = evalCondC(conds[i], snap, ctxName); } catch (e) { ok = false; }
      if (!ok) return false;
    }
    return true;
  }
  function matchContexts(snap) {
    var s = snap;
    if (!s) { try { s = snapshotNow(); } catch (e) { s = null; } }
    var byPriority = function (a, b) { return (b.priority || 0) - (a.priority || 0); };
    var base = [], dep = [];
    state.contexts.forEach(function (d) {
      (defUsesPhase2(d) ? dep : base).push(d);
    });
    var baseHits = base.filter(function (d) { return contextMatches(d, s, null); });
    baseHits.sort(byPriority);
    var baseWinner = baseHits.length ? baseHits[0].name : null;
    var depHits = dep.filter(function (d) { return contextMatches(d, s, baseWinner); });
    var hits = baseHits.concat(depHits);
    hits.sort(byPriority);
    return hits;
  }
  function currentContext(snap) {
    var hits = matchContexts(snap);
    return hits.length ? hits[0].name : null;
  }
  function getContext() {
    var snap = null;
    try { snap = snapshotNow(); } catch (e) { /* 取れない場合は null */ }
    return currentContext(snap);
  }
  function condContext(name) {
    return function (snap) {
      return currentContext(snap) === name ? name : null;
    };
  }
  function setContexts(list) {
    state.contexts = Array.isArray(list) ? list.slice() : [];
    return state.contexts.length;
  }
  function seqTapAt(center, label) {
    if (state.seq.dryRun) {
      seqLog('[dry] tap ' + label + ' @(' + center.x + ',' + center.y + ')');
      return Promise.resolve(null);
    }
    seqLog('tap ' + label);
    return tap({ x: center.x, y: center.y }, { seq: 'pointer', wait: state.seq.settleMs });
  }
  function execStep(step, path) {
    state.seq.executed++;
    if (state.seq.executed > state.seq.maxSteps) {
      return Promise.reject(new Error('maxSteps 超過 (' + state.seq.maxSteps + ')'));
    }
    if (state.seq.stopRequested) return Promise.reject(SEQSTOP);
    var key = Object.keys(step)[0];

    if (step.log !== undefined) { seqLog(path + ' log: ' + step.log); return Promise.resolve(); }
    if (step.sleep !== undefined) { return sleepCancellable(step.sleep); }
    if (step.tap !== undefined) {
      return seqWaitFor('button ' + step.tap, condButton(step.tap), step.timeout)
        .then(function (btn) { return seqTapAt(btn.center, step.tap); });
    }
    if (step.tapText !== undefined) {
      var findTextTarget = function (snap) {
        if (!snap) return null;
        var pools = [snap.buttons, snap.candidates || []];
        for (var p = 0; p < pools.length; p++) {
          for (var i = 0; i < pools[p].length; i++) {
            var b = pools[p][i];
            if (b.labels.some(function (l) { return l.indexOf(step.tapText) !== -1; })) return b;
          }
        }
        return condText(step.tapText)(snap);
      };
      return seqWaitFor('text ' + step.tapText, findTextTarget, step.timeout)
        .then(function (t) { return seqTapAt(t.center, 'text:' + step.tapText); });
    }
    if (step.tapAt !== undefined) {
      return seqTapAt({ x: step.tapAt[0], y: step.tapAt[1] }, 'at');
    }
    if (step.waitButton !== undefined) {
      return seqWaitFor('button ' + step.waitButton, condButton(step.waitButton), step.timeout)
        .then(function () { seqLog(path + ' ok: ' + step.waitButton); });
    }
    if (step.waitText !== undefined) {
      return seqWaitFor('text ' + step.waitText, condText(step.waitText), step.timeout)
        .then(function () { seqLog(path + ' ok: text ' + step.waitText); });
    }
    if (step.waitTextUnder !== undefined) {
      var wtu = step.waitTextUnder;
      return seqWaitFor('textUnder ' + wtu[0], function () {
        return hasTextUnder(wtu[0], wtu[1]) ? true : null;
      }, step.timeout).then(function () {
        seqLog(path + ' ok: textUnder ' + wtu[0] +
          (wtu[1] === undefined ? ' (テキスト存在)' : ' ∋ ' + wtu[1]));
      });
    }
    if (step.waitImageUnder !== undefined) {
      var wiu = step.waitImageUnder;
      return seqWaitFor('imageUnder ' + wiu[0], function () {
        return hasImageUnder(wiu[0], wiu[1]) ? true : null;
      }, step.timeout).then(function () {
        seqLog(path + ' ok: imageUnder ' + wiu[0] + ' ∋ ' + wiu[1]);
      });
    }
    if (step.waitPath !== undefined) {
      return seqWaitFor('path ' + step.waitPath, function () {
        return location.pathname.indexOf(step.waitPath) !== -1 ? true : null;
      }, step.timeout).then(function () { seqLog(path + ' ok: path ' + step.waitPath); });
    }
    if (step.tapPath !== undefined) {
      var findByPath = function (snap) {
        if (!snap) return null;
        var all = snap.buttons.concat(snap.candidates || []);
        for (var i = 0; i < all.length; i++) {
          if (all[i].path === step.tapPath) return all[i];
        }
        return null;
      };
      return seqWaitFor('path-tap ' + step.tapPath, findByPath, step.timeout)
        .then(function (t) { return seqTapAt(t.center, 'path:' + step.tapPath); });
    }
    if (step.tapImage !== undefined) {
      // そのファイル名を持つ画像のうち 0 番目 (DFS 順) の中心を tap。
      // 出現するまで待つ (step.timeout)。中心が取れない画像は対象外。
      var findImage = function (snap) {
        var im = condImage(step.tapImage)(snap);
        return im && im.center ? im : null;
      };
      return seqWaitFor('image-tap ' + step.tapImage, findImage, step.timeout)
        .then(function (im) { return seqTapAt(im.center, 'image:' + step.tapImage); });
    }
    if (step.waitGone !== undefined) {
      return seqWaitFor('gone ' + step.waitGone, function (snap) {
        return snap && !condButton(step.waitGone)(snap) ? true : null;
      }, step.timeout).then(function () { seqLog(path + ' ok: gone ' + step.waitGone); });
    }
    if (step.waitContext !== undefined) {
      return seqWaitFor('context ' + step.waitContext,
        condContext(step.waitContext), step.timeout)
        .then(function () { seqLog(path + ' ok: context ' + step.waitContext); });
    }
    if (step.tool !== undefined) {
      // __scProbe.tools に登録されたユーザー定義関数を実行する。
      // 関数には {args, snap, step, log} が渡り、Promise を返せば
      // 完了まで待つ。dryRun では実行しない (ツールの副作用は止められないため)。
      var toolFn = state.tools ? state.tools[step.tool] : null;
      if (typeof toolFn !== 'function') {
        return Promise.reject(new Error('tool が見つからない: ' + step.tool +
          ' (__scProbe.tools に登録してください)'));
      }
      if (state.seq.dryRun) {
        seqLog(path + ' dry-run: tool ' + step.tool + ' は実行しません');
        return Promise.resolve();
      }
      seqLog(path + ' tool: ' + step.tool);
      var toolSnap = null;
      try { toolSnap = snapshotNow(); } catch (e) { /* snap は null */ }
      var toolCtx = {
        args: step.args,
        snap: toolSnap,
        step: step,
        log: function (m) { seqLog(path + ' tool ' + step.tool + ': ' + m); },
      };
      try {
        return Promise.resolve(toolFn(toolCtx)).then(function () {});
      } catch (e) {
        return Promise.reject(e);
      }
    }
    if (step.if !== undefined) {
      var snap = null;
      try { snap = snapshotNow(); } catch (e) { /* 条件は false 扱い */ }
      var branch = evalCond(step.if, snap) ? (step.then || []) : (step.else || []);
      seqLog(path + ' if -> ' + (branch === (step.then || []) ? 'then' : 'else'));
      return execSteps(branch, path + '.if');
    }
    if (step.repeat !== undefined) {
      var chain = Promise.resolve();
      for (var i = 0; i < step.repeat; i++) {
        (function (n) {
          chain = chain.then(function () { return execSteps(step.do || [], path + '.rep' + n); });
        })(i);
      }
      return chain;
    }
    return Promise.reject(new Error('unknown step (' + key + '): ' +
      JSON.stringify(step).slice(0, 120)));
  }
  function execSteps(steps, prefix) {
    var chain = Promise.resolve();
    steps.forEach(function (step, i) {
      chain = chain.then(function () { return execStep(step, (prefix || '') + '/' + i); });
    });
    return chain;
  }
  function run(flowOrName, opts) {
    opts = opts || {};
    if (state.seq.running) return Promise.reject(new Error('既に実行中'));
    var flow = typeof flowOrName === 'string' ? state.flows[flowOrName] : flowOrName;
    if (!Array.isArray(flow)) {
      return Promise.reject(new Error('フローは配列か登録名で指定してください: ' + flowOrName));
    }
    state.seq.running = true;
    state.seq.stopRequested = false;
    state.seq.executed = 0;
    state.seq.log = [];
    state.seq.maxSteps = opts.maxSteps || 200;
    state.seq.pollMs = opts.pollMs || 400;
    state.seq.settleMs = opts.settleMs !== undefined ? opts.settleMs : 500;
    state.seq.dryRun = !!opts.dryRun;
    var started = wallNow();
    seqLog('開始 (' + flow.length + ' steps' + (state.seq.dryRun ? ', dry-run' : '') + ')');
    return execSteps(flow, '')
      .then(function () {
        // 最終ステップの sleep 中に止められた場合も stopped とする
        return state.seq.stopRequested ? 'stopped' : 'done';
      }, function (e) {
        if (e === SEQSTOP || state.seq.stopRequested) return 'stopped';
        throw e;
      })
      .then(function (status) { return { status: status }; },
        function (e) {
          return { status: e && e.seqTimeout ? 'timeout' : 'error',
            error: String(e && e.message || e) };
        })
      .then(function (res) {
        state.seq.running = false;
        res.executed = state.seq.executed;
        res.elapsedMs = wallNow() - started;
        res.log = state.seq.log;
        seqLog('終了: ' + res.status + ' (' + res.executed + ' steps, ' +
          res.elapsedMs + 'ms)');
        return res;
      });
  }
  function stopSeq() {
    if (!state.seq.running) return false;
    state.seq.stopRequested = true;
    seqLog('停止リクエスト');
    return true;
  }
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.seq.running) stopSeq();
  });

  function canvasReport() {
    // DOM 上の canvas を取りこぼしなく列挙 (getContext 未経由のものも)
    safe(function () {
      document.querySelectorAll('canvas').forEach(function (el) { registerCanvas(el, 'dom-scan'); });
    });
    return state.canvasRecords.map(function (rec) {
      var el = rec.el;
      var rect = safe(function () { return el.getBoundingClientRect(); }, null);
      return {
        id: rec.id, source: rec.source,
        width: el.width, height: el.height,
        inDom: safe(function () { return document.contains(el); }, false),
        rect: rect ? { x: round2(rect.x), y: round2(rect.y),
          width: round2(rect.width), height: round2(rect.height) } : null,
        contexts: rec.contexts,
      };
    });
  }

  function scriptReport() {
    var urls = new Set();
    safe(function () {
      document.querySelectorAll('script[src]').forEach(function (s) { urls.add(s.src); });
    });
    safe(function () {
      performance.getEntriesByType('resource').forEach(function (e) {
        if (/\.js($|\?)/.test(e.name)) urls.add(e.name);
      });
    });
    var all = Array.from(urls);
    return {
      totalJs: all.length,
      interesting: all.filter(function (u) { return /pixi|enza|game|main|app|bundle|index/i.test(u); }).slice(0, 100),
      all: all.slice(0, 200),
    };
  }

  function buildReport() {
    noteUrl('poll');
    var dump = dumpStage();
    var pixi = safe(function () { return window.PIXI; }, null);
    var fillSamples = Array.from(state.fillTextByKey.values())
      .sort(function (a, b) { return b.count - a.count; }).slice(0, 100);
    var stageTextCount = dump.stages.reduce(function (n, s) { return n + s.stats.textCount; }, 0);

    var report = {
      probe: { version: VERSION, generatedAt: nowIso(), href: safe(function () { return location.href; }, null),
        userAgent: safe(function () { return navigator.userAgent; }, null),
        installedAt: state.installedAt, readyStateAtInstall: state.readyStateAtInstall,
        resourcesAlreadyLoadedAtInstall: state.resourcesAtInstall },
      q1_pixiGlobal: {
        present: !!pixi,
        version: pixi ? safe(function () { return pixi.VERSION; }, null) : null,
        keys: pixi ? safe(function () { return Object.keys(pixi).slice(0, 120); }, []) : [],
      },
      q2_stageAccess: {
        found: dump.stages.length > 0,
        viaRenderHook: dump.capture.renderCalls > 0,
        capture: dump.capture,
        candidates: dump.scan.candidates,
        scanVisited: dump.scan.visited, scanTruncated: dump.scan.truncated,
        stagesDumped: dump.stages.map(function (s) {
          return { candidatePath: s.candidatePath, kind: s.kind, nodes: s.stats.nodes };
        }),
      },
      q3_textReadability: {
        viaStageTextNodes: stageTextCount,
        viaFillTextHookDistinct: state.fillTextByKey.size,
        viaFillTextHookTotal: state.fillTextTotal,
        fillTextSamples: fillSamples,
        assessment: stageTextCount > 0 ? 'stage-text-readable'
          : state.fillTextByKey.size > 0 ? 'filltext-only' : 'none-yet',
      },
      q4_textures: dump.stages.map(function (s) {
        return { candidatePath: s.candidatePath, unique: s.stats.textures.unique,
          classification: s.stats.textures.classification, top: s.stats.textures.top };
      }),
      q5_urlRouting: {
        timeline: state.urlTimeline.slice(),
        distinctHrefs: new Set(state.urlTimeline.map(function (u) { return u.href; })).size,
      },
      canvases: canvasReport(),
      scripts: scriptReport(),
      stages: dump.stages,
      errors: state.errors.slice(),
    };
    state.lastReport = report;
    log('report ready. Q1 PIXI:', report.q1_pixiGlobal.present,
      '| Q2 stage:', report.q2_stageAccess.found,
      '| Q3 text:', report.q3_textReadability.assessment,
      '| Q5 urls:', report.q5_urlRouting.distinctHrefs);
    return report;
  }

  function downloadReport() {
    var report = state.lastReport || buildReport();
    var blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sc-probe-report-' + new NATIVE_DATE().toISOString().replace(/[:.]/g, '-') + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function downloadSnapshot() {
    var snap = snapshotNow();
    if (!snap) { log('snapshot が取れません (stage 未捕捉)'); return null; }
    var blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sc-snapshot-' + new NATIVE_DATE().toISOString().replace(/[:.]/g, '-') + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    return snap;
  }

  function copyReport() {
    var report = state.lastReport || buildReport();
    var text = JSON.stringify(report, null, 2);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { log('report copied'); });
    }
    return Promise.reject(new Error('clipboard unavailable'));
  }

  // -------------------------------------------------------------- パネル
  function buildPanel() {
    if (!document.body || document.getElementById('sc-probe-panel')) return;
    var panel = document.createElement('div');
    panel.id = 'sc-probe-panel';
    panel.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:2147483647;' +
      'background:rgba(20,20,28,.92);color:#eee;font:12px/1.5 monospace;' +
      'padding:8px 10px;border-radius:8px;max-width:340px;box-shadow:0 2px 10px rgba(0,0,0,.5)';
    var title = document.createElement('div');
    title.textContent = 'sc-probe v' + VERSION + ' (read-only)';
    title.style.cssText = 'font-weight:bold;margin-bottom:6px';
    panel.appendChild(title);

    var status = document.createElement('div');
    status.id = 'sc-probe-status';
    status.textContent = '待機中。画面を切り替えてから「ダンプ」を押してください。';
    status.style.cssText = 'white-space:pre-wrap;margin-bottom:6px;color:#bcd';
    panel.appendChild(status);

    function mkBtn(label, fn) {
      var b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = 'margin:0 4px 4px 0;padding:3px 8px;border-radius:4px;' +
        'border:1px solid #556;background:#2a2a3a;color:#eee;cursor:pointer;font:12px monospace';
      b.addEventListener('click', function () {
        try { fn(); } catch (e) { status.textContent = 'エラー: ' + e.message; pushError('panel', e); }
      });
      panel.appendChild(b);
      return b;
    }
    mkBtn('ダンプ', function () {
      var r = buildReport();
      status.textContent =
        'Q1 PIXI露出: ' + (r.q1_pixiGlobal.present ? 'あり (' + r.q1_pixiGlobal.version + ')' : 'なし') + '\n' +
        'Q2 stage到達: ' + (r.q2_stageAccess.found ? '可 (' + r.q2_stageAccess.stagesDumped.map(function (s) { return s.nodes + ' nodes'; }).join(', ') + ')' : '不可') + '\n' +
        'Q3 テキスト: ' + r.q3_textReadability.assessment +
        ' (stage ' + r.q3_textReadability.viaStageTextNodes + ' / fillText ' + r.q3_textReadability.viaFillTextHookDistinct + ')\n' +
        'Q5 URL変化: ' + r.q5_urlRouting.distinctHrefs + ' 件';
    });
    mkBtn('JSON保存', downloadReport);
    mkBtn('コピー', function () {
      copyReport().then(function () { status.textContent = 'レポートをコピーしました'; },
        function () { status.textContent = 'コピー失敗。JSON保存を使ってください'; });
    });
    mkBtn('隠す', function () { panel.style.display = 'none'; });
    mkBtn('ポップアップUI', function () {
      var on = setOverlay(!isUiOpen());
      status.textContent = 'ポップアップUI: ' + (on ? 'OPEN (別ウィンドウに表示中)' : 'CLOSED');
    });

    var tapRow = document.createElement('div');
    tapRow.style.cssText = 'margin-top:2px';
    var tapInput = document.createElement('input');
    tapInput.placeholder = 'ボタン名 例: noticeButton';
    tapInput.style.cssText = 'width:170px;margin-right:4px;padding:3px;border-radius:4px;' +
      'border:1px solid #556;background:#111;color:#eee;font:12px monospace';
    var tapSel = document.createElement('select');
    tapSel.style.cssText = 'padding:3px;border-radius:4px;border:1px solid #556;' +
      'background:#111;color:#eee;font:12px monospace';
    ['pointer', 'touch', 'mouse', 'full'].forEach(function (o) {
      var op = document.createElement('option');
      op.value = o; op.textContent = o;
      tapSel.appendChild(op);
    });
    tapRow.appendChild(tapInput);
    tapRow.appendChild(tapSel);
    panel.appendChild(tapRow);
    mkBtn('タップ実験', function () {
      var name = (tapInput.value || '').trim();
      if (!name) { status.textContent = 'ボタン名を入力してください'; return; }
      status.textContent = 'tap 送信中: ' + name + ' (' + tapSel.value + ')';
      tap(name, { seq: tapSel.value }).then(function (rep) {
        status.textContent = 'tap 結果: ' + name +
          '\nchanged=' + rep.changed + '\nhref=' + rep.hrefAfter;
      }, function (e) { status.textContent = 'tap 失敗: ' + e.message; });
    });

    var flowArea = document.createElement('textarea');
    flowArea.style.cssText = 'width:100%;box-sizing:border-box;margin-top:4px;' +
      'border-radius:4px;border:1px solid #556;background:#111;color:#eee;font:11px monospace';
    flowArea.rows = 6;
    flowArea.value = JSON.stringify(state.flows.noticeDemo, null, 1);
    panel.appendChild(flowArea);
    function runFromPanel(dry) {
      var flow;
      try { flow = JSON.parse(flowArea.value); }
      catch (e) { status.textContent = 'フロー JSON の解析失敗: ' + e.message; return; }
      status.textContent = 'フロー実行中' + (dry ? ' (dry-run)' : '') + '… Esc で停止';
      run(flow, { dryRun: dry }).then(function (res) {
        status.textContent = 'フロー終了: ' + res.status +
          ' (' + res.executed + ' steps, ' + res.elapsedMs + 'ms)' +
          (res.error ? '\n' + res.error : '');
      }, function (e) { status.textContent = 'フロー失敗: ' + e.message; });
    }
    mkBtn('フロー実行', function () { runFromPanel(false); });
    mkBtn('ドライラン', function () { runFromPanel(true); });
    mkBtn('停止', function () {
      status.textContent = stopSeq() ? '停止リクエスト送信' : '実行中のフローはありません';
    });

    document.body.appendChild(panel);

    window.addEventListener('keydown', function (e) {
      if (e.altKey && e.shiftKey && (e.key === 'P' || e.key === 'p')) {
        panel.style.display = panel.style.display === 'none' ? '' : 'none';
      }
      if (e.altKey && e.shiftKey && (e.key === 'O' || e.key === 'o')) {
        setOverlay(!state.overlay.visible);
      }
    });
    setInterval(function () { noteUrl('poll'); }, 1000);
    log('panel ready (Alt+Shift+P で表示切替)');
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', buildPanel);
    } else {
      buildPanel();
    }
    // SPA で body が差し替わる等に備えた遅延リトライ
    var tries = 0;
    var iv = setInterval(function () {
      if (document.getElementById('sc-probe-panel') || ++tries > 20) { clearInterval(iv); return; }
      buildPanel();
    }, 1000);
  }

  var api = {
    version: VERSION,
    dump: dumpStage,
    report: buildReport,
    download: downloadReport,
    scan: scanGlobals,
    snapshot: snapshotNow,
    snapshotWithTree: snapshotWithTree,
    downloadSnapshot: downloadSnapshot,
    tap: tap,
    run: run,
    stop: stopSeq,
    flows: state.flows,
    overlay: setOverlay,
    openUI: openUI,
    closeUI: closeUI,
    refreshUI: refreshUI,
    uiTap: handleMirrorTap,
    setRec: setRec,
    watchPos: watchPos,
    watchTree: watchTree,
    textsUnder: textsUnder,
    textsUnderDetailed: textsUnderDetailed,
    imagesUnder: imagesUnder,
    imagesUnderDetailed: imagesUnderDetailed,
    getContext: getContext,
    matchContexts: matchContexts,
    setContexts: setContexts,
    evalConditions: evalConditions,
    getConsole: getConsole,
    flowText: function () {
      return state.ui.els.flowArea ? state.ui.els.flowArea.value : null;
    },
    highlight: function (name) {
      state.overlay.highlight = name || null;
      if (state.overlay.visible) refreshOverlay();
      return state.overlay.highlight;
    },
    state: state,
  };
  // __scProbe.tools = {名前: 関数} の代入でも、__scProbe.tools.名前 = 関数
  // の追加でも登録できるようにアクセサにする (実体は state.tools)。
  Object.defineProperty(api, 'tools', {
    get: function () { return state.tools; },
    set: function (v) {
      state.tools = (v && typeof v === 'object') ? v : {};
    },
    enumerable: true, configurable: true,
  });
  // __scProbe.contexts = [...] の代入でも、.push(...) でも定義を差し替え
  // られるようにアクセサにする (実体は state.contexts)。
  Object.defineProperty(api, 'contexts', {
    get: function () { return state.contexts; },
    set: function (v) { setContexts(v); },
    enumerable: true, configurable: true,
  });
  window.__scProbe = api;

  log('installed v' + VERSION + ' @ ' + state.installedAt +
    ' (readyState=' + state.readyStateAtInstall +
    ', resources already loaded=' + state.resourcesAtInstall + ')');
})();
