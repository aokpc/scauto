// ==UserScript==
// @name         ShinyColors Time Control (sc-probe companion)
// @namespace    local.sc-probe
// @version      1.0.0
// @description  シャニマス (enza) 用の時間操作モジュール。rAF ゲート (フリーズ/ステップ/低速)、仮想時計 (performance.now / Date / AudioContext)、タイマーゲート、メディア速度を提供する。副作用が大きいため本体プローブ (shinycolors-pixi-probe) から分離した単体スクリプト。必要なときだけ有効化すること。
// @match        https://shinycolors.enza.fun/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/*
 * 本体プローブ v0.7.0–v0.11.0 に搭載していた時間操作系を、そのまま
 * 単体スクリプトとして切り出したもの (v0.12.0 で分離)。
 * 実機ではフェスのタイミングゲージを遅くできることが確認できている
 * (ゲージはゲーム初期化時に捕捉した Date 参照で駆動されていたため、
 * Date コンストラクタの差し替えは document-start の既定 ON)。
 * 副作用: 長時間フリーズするとページ内の Date が実時間から遅れる。
 * セッション系の不整合が出たら無効化して再読み込みすること。
 *
 * API: window.__scTime
 *   freeze() / thaw() / step(n) / setSpeed(x)
 *   setClock({perf, date, audio}) / setTimerGate(bool) / setMediaRate(x)
 *   state() … 現在のゲート/時計状態
 *   Alt+Shift+F でフリーズ切替
 */

(function () {
  'use strict';

  if (typeof window === 'undefined') return;

  const VERSION = '1.0.0';
  const PREFIX = '[sc-time]';
  const NATIVE_DATE = Date; // 包摂前のネイティブ Date (内部用)

  function safe(fn, fallback) {
    try { return fn(); } catch (e) { return fallback; }
  }
  function round2(n) {
    return typeof n === 'number' && isFinite(n) ? Math.round(n * 100) / 100 : n;
  }
  function trunc(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  const errors = [];
  function pushError(where, e) {
    errors.push({ where: where, message: String(e && e.message || e) });
    if (errors.length > 50) errors.shift();
  }
  function log() {
    const args = [PREFIX].concat(Array.prototype.slice.call(arguments));
    try { console.log.apply(console, args); } catch (e) { /* noop */ }
  }

  // ------------------------------------- Phase 4: rAF ゲート (フリーズ/ステップ)
  // ページの requestAnimationFrame を差し替え、フレーム配信を制御する。
  // フリーズ中もイベントループ自体は回るので、ポップアップ UI や
  // プローブ自身のネイティブタイマーは動き続ける (ビジーループ方式との違い)。
  // ゲーム側の setTimeout/setInterval は v0.10.0 から仮想タイマーに載せ替え
  // られ、フリーズ中は止まり、スロー時は仮想ペースで進む。
  // コールバックへ渡す時刻は仮想時刻: 通常は実時間に追随するが、
  // フリーズ中は止まり、ステップ時は 1 フレーム = 1000/60 ms ずつ進む。
  // 解凍時に delta が巨大化してアニメーションがジャンプするのを防ぐため。
  // performance.now() は仮想時計化される (v0.8.0、既定 ON)。v0.10.0 から
  // setTimeout/setInterval も仮想時計に載せ替える (タイマーゲート)。
  // 対象外は Worker とサーバー側の時刻で、これらは進む。
  const frameGate = {
    installed: false, frozen: false, stepBudget: 0,
    pending: new Map(), nextId: 1,
    vTime: 0, lastNativeTime: 0,
    deliveredFrames: 0, steppedFrames: 0, heldFrames: 0,
    speed: 1, speedAcc: 0, throttledFrames: 0,
    nativeRaf: null, nativePerfNow: null, nativeDateNow: null,
    perfVirtual: false, dateVirtual: false, epochBase: 0,
    perfReads: 0, dateReads: 0, audioVirtual: false,
    nativeDateCtor: null, wrappedDate: null, nativePerfProtoNow: null,
  };
  function perfNow() {
    // プローブ内部用は常にネイティブ時計 (仮想化の影響を受けない)
    const t = frameGate.nativePerfNow
      ? safe(function () { return frameGate.nativePerfNow(); }, null) : null;
    if (typeof t === 'number') return t;
    const t2 = safe(function () { return performance.now(); }, null);
    return typeof t2 === 'number' ? t2 : NATIVE_DATE.now();
  }
  function wallNow() {
    // 実時間の壁時計 (仮想化の影響を受けない)。watchPos の経過計測用。
    const t = frameGate.nativeDateNow
      ? safe(function () { return frameGate.nativeDateNow.call(NATIVE_DATE); }, null) : null;
    return typeof t === 'number' ? t : NATIVE_DATE.now();
  }
  function virtualPerfNow() { frameGate.perfReads++; return frameGate.vTime; }
  function virtualDateNow() {
    frameGate.dateReads++;
    return Math.round(frameGate.epochBase + frameGate.vTime);
  }
  function framePump(nativeTime) {
    // 次フレームのポンプを先に予約してから配信する
    safe(function () { frameGate.nativeRaf.call(window, framePump); });
    const t = typeof nativeTime === 'number' ? nativeTime : perfNow();
    const delta = t - frameGate.lastNativeTime;
    frameGate.lastNativeTime = t;
    if (frameGate.frozen) {
      if (frameGate.stepBudget <= 0) {
        if (frameGate.pending.size || timerGate.timers.size) frameGate.heldFrames++;
        return;
      }
      // ステップ時は rAF コールバックが無くても仮想時刻を進め、
      // 期日を迎えた仮想タイマーも配信する (タイマー駆動の更新を
      // 1フレームずつ刻むため。v0.10.0 で挙動を変更)。
      frameGate.stepBudget--;
      frameGate.steppedFrames++;
      frameGate.vTime += 1000 / 60;
      frameGate.deliveredFrames++;
      deliverRafBatch();
      deliverDueTimers();
      return;
    }
    if (frameGate.speed >= 1) {
      // 仮想時計は pending が無くても実時間に追随させる
      // (performance.now 仮想化の基準になるため)
      frameGate.vTime += Math.max(0, delta);
      if (frameGate.pending.size) {
        frameGate.deliveredFrames++;
        deliverRafBatch();
      }
      deliverDueTimers();
      return;
    }
    // スローモーションはゲート側の間引き配信で実現する。
    // ticker.shared.speed は enza の手動 render ループに効かない (実測)。
    frameGate.speedAcc += frameGate.speed;
    if (frameGate.speedAcc < 1) {
      frameGate.throttledFrames++;
      return;
    }
    frameGate.speedAcc = Math.min(1, frameGate.speedAcc - 1);
    // 間引き時は配信1回 = 1/60 秒として進める (delta 方式も遅くなる)
    frameGate.vTime += 1000 / 60;
    frameGate.deliveredFrames++;
    deliverRafBatch();
    deliverDueTimers();
  }
  function deliverRafBatch() {
    const batch = Array.from(frameGate.pending.values());
    frameGate.pending.clear();
    batch.forEach(function (cb) {
      try { cb.call(window, frameGate.vTime); }
      catch (e) { pushError('raf-callback', e); }
    });
  }
  (function installRafGate() {
    const nRaf = safe(function () { return window.requestAnimationFrame; }, null);
    if (typeof nRaf !== 'function') return;
    frameGate.nativeRaf = nRaf;
    frameGate.nativePerfNow = safe(function () {
      return performance.now.bind(performance);
    }, null);
    frameGate.nativeDateNow = NATIVE_DATE.now;
    frameGate.nativeDateCtor = NATIVE_DATE;
    frameGate.vTime = perfNow();
    frameGate.lastNativeTime = frameGate.vTime;
    frameGate.epochBase = safe(function () {
      return frameGate.nativeDateNow.call(NATIVE_DATE);
    }, frameGate.vTime) - frameGate.vTime;
    // performance.now を仮想時計に差し替える (既定 ON)
    frameGate.perfVirtual = true;
    safe(function () { performance.now = virtualPerfNow; });
    // Performance.prototype.now 経由の読みも捕まえる (インスタンスへの
    // 代入だけでは prototype 参照で素通りされるため)
    frameGate.nativePerfProtoNow = safe(function () {
      const proto = Object.getPrototypeOf(performance);
      const d = proto && Object.getOwnPropertyDescriptor(proto, 'now');
      return d && typeof d.value === 'function' ? d.value : null;
    }, null);
    if (frameGate.nativePerfProtoNow) {
      safe(function () {
        Object.getPrototypeOf(performance).now = virtualPerfNow;
      });
    }
    // Date コンストラクタも document-start から包む (v0.11.0)。
    // トグル式だとゲーム初期化時にネイティブ参照を捕捉されて素通りに
    // なるため、最初から包んだ状態で渡す (実機所見を受けた変更)。
    frameGate.wrappedDate = buildWrappedDate();
    frameGate.dateVirtual = true;
    safe(function () { window.Date = frameGate.wrappedDate; });
    window.requestAnimationFrame = function (cb) {
      const id = frameGate.nextId++;
      if (typeof cb === 'function') frameGate.pending.set(id, cb);
      return id;
    };
    window.cancelAnimationFrame = function (id) {
      frameGate.pending.delete(id);
    };
    frameGate.installed = true;
    safe(function () { nRaf.call(window, framePump); });
  })();
  // ------------------------------------- タイマーゲート (v0.10.0)
  // window.setTimeout/setInterval を仮想時計に載せ替える。フリーズ中は
  // 止まり、スロー時は仮想ペースで進む。登録時点の仮想時刻 + delay が
  // 期日で、framePump が毎ネイティブフレーム期日判定する。
  // 既定 ON。OFF にすると新規登録はネイティブに直通する (その間は
  // フリーズしても止まらない)。OFF→ON の切替前にネイティブで登録
  // されたタイマーは、後から ON にしても仮想側には移らない点に注意。
  // プローブ自身のタイマーは下の native* ヘルパーで実時間のまま使う。
  const timerGate = {
    enabled: true,
    timers: new Map(), nextId: 1000000,
    regs: 0, delivered: 0,
    nativeSetTimeout: null, nativeSetInterval: null,
    nativeClearTimeout: null, nativeClearInterval: null,
  };
  function nativeSetTimeout(fn, ms) {
    const f = timerGate.nativeSetTimeout;
    return f ? f.call(window, fn, ms) : 0;
  }
  function nativeSetInterval(fn, ms) {
    const f = timerGate.nativeSetInterval;
    return f ? f.call(window, fn, ms) : 0;
  }
  function nativeClearTimeout(id) {
    const f = timerGate.nativeClearTimeout;
    if (f) f.call(window, id);
  }
  function nativeClearInterval(id) {
    const f = timerGate.nativeClearInterval;
    if (f) f.call(window, id);
  }
  function registerVirtualTimer(kind, cb, delay, args) {
    const id = ++timerGate.nextId;
    const d = typeof delay === 'number' && isFinite(delay) ? Math.max(0, delay) : 0;
    timerGate.timers.set(id, {
      id: id, kind: kind, cb: cb, args: args,
      dueV: frameGate.vTime + d, delay: d,
    });
    timerGate.regs++;
    return id;
  }
  function fireVirtualTimer(entry, nowV) {
    if (entry.kind === 'interval') {
      // 次回を仮想時計で再設定。遅れ分は切り捨ててバーストを防ぐ。
      entry.dueV = Math.max(entry.dueV + entry.delay, nowV + entry.delay);
    } else {
      timerGate.timers.delete(entry.id);
    }
    timerGate.delivered++;
    try { entry.cb.apply(window, entry.args); }
    catch (e) { pushError('timer-callback', e); }
  }
  function deliverDueTimers() {
    if (!timerGate.enabled || !timerGate.timers.size) return;
    const nowV = frameGate.vTime;
    const due = [];
    timerGate.timers.forEach(function (entry) {
      if (entry.dueV <= nowV) due.push(entry);
    });
    if (!due.length) return;
    due.sort(function (a, b) { return a.dueV - b.dueV || a.id - b.id; });
    // 1フレームあたりの発火数に上限を付け、暴走コールバックで
    // フレームが詰まらないようにする。残りは次フレームで拾う。
    let budget = 1000;
    due.forEach(function (entry) {
      if (budget-- <= 0) return;
      if (!timerGate.timers.has(entry.id)) return;
      fireVirtualTimer(entry, nowV);
    });
  }
  function flushHeldTimers() {
    if (!timerGate.timers.size) return;
    const all = Array.from(timerGate.timers.values());
    all.sort(function (a, b) { return a.dueV - b.dueV || a.id - b.id; });
    const nowV = frameGate.vTime;
    all.forEach(function (entry) {
      if (!timerGate.timers.has(entry.id)) return;
      // 解凍時は溜まった分を1回だけ発火し、interval は現在時刻から
      // 数え直す (フリーズ期間の未発火分を一気に連打しない)。
      if (entry.kind === 'interval') entry.dueV = nowV + entry.delay;
      else timerGate.timers.delete(entry.id);
      timerGate.delivered++;
      try { entry.cb.apply(window, entry.args); }
      catch (e) { pushError('timer-callback', e); }
    });
  }
  function setTimerGate(on) {
    const next = !!on;
    if (timerGate.enabled === next) return timerGate.enabled;
    timerGate.enabled = next;
    if (!next) {
      // OFF にする時点で溜まっている仮想タイマーは置き去りにせず
      // すぐ発火する (以後は新規登録がネイティブ直通になる)。
      flushHeldTimers();
    }
    log('timer gate: ' + (timerGate.enabled ? 'ON (仮想時計)' : 'OFF (実時間・ネイティブ直通)'));
    return timerGate.enabled;
  }
  (function installTimerGate() {
    timerGate.nativeSetTimeout = safe(function () { return window.setTimeout; }, null);
    timerGate.nativeSetInterval = safe(function () { return window.setInterval; }, null);
    timerGate.nativeClearTimeout = safe(function () { return window.clearTimeout; }, null);
    timerGate.nativeClearInterval = safe(function () { return window.clearInterval; }, null);
    if (typeof timerGate.nativeSetTimeout !== 'function' ||
      typeof timerGate.nativeSetInterval !== 'function') return;
    window.setTimeout = function (cb, delay) {
      if (typeof cb !== 'function' || !timerGate.enabled) {
        return timerGate.nativeSetTimeout.apply(window, arguments);
      }
      const args = Array.prototype.slice.call(arguments, 2);
      return registerVirtualTimer('timeout', cb, delay, args);
    };
    window.setInterval = function (cb, delay) {
      if (typeof cb !== 'function' || !timerGate.enabled) {
        return timerGate.nativeSetInterval.apply(window, arguments);
      }
      const args = Array.prototype.slice.call(arguments, 2);
      return registerVirtualTimer('interval', cb, delay, args);
    };
    window.clearTimeout = function (id) {
      if (timerGate.timers.has(id)) { timerGate.timers.delete(id); return; }
      if (timerGate.nativeClearTimeout) timerGate.nativeClearTimeout.call(window, id);
    };
    window.clearInterval = function (id) {
      if (timerGate.timers.has(id)) { timerGate.timers.delete(id); return; }
      if (timerGate.nativeClearInterval) timerGate.nativeClearInterval.call(window, id);
    };
  })();
  function pixiTicker() {
    const pixi = safe(function () { return window.PIXI; }, null);
    if (!pixi) return null;
    return safe(function () { return pixi.ticker && pixi.ticker.shared; }, null) ||
      safe(function () { return pixi.Ticker && pixi.Ticker.shared; }, null);
  }
  function frameState() {
    const t = pixiTicker();
    return {
      gateInstalled: frameGate.installed,
      frozen: frameGate.frozen,
      stepBudget: frameGate.stepBudget,
      heldCallbacks: frameGate.pending.size,
      deliveredFrames: frameGate.deliveredFrames,
      steppedFrames: frameGate.steppedFrames,
      heldFrames: frameGate.heldFrames,
      gateSpeed: frameGate.speed,
      throttledFrames: frameGate.throttledFrames,
      perfVirtual: frameGate.perfVirtual,
      dateVirtual: frameGate.dateVirtual,
      perfReads: frameGate.perfReads,
      dateReads: frameGate.dateReads,
      audioVirtual: frameGate.audioVirtual,
      timerGate: timerGate.enabled,
      timerHeld: timerGate.timers.size,
      timerRegs: timerGate.regs,
      timerDelivered: timerGate.delivered,
      virtualTimeMs: Math.round(frameGate.vTime),
      tickerSpeed: t ? safe(function () { return t.speed; }, null) : null,
      media: findMedia(),
    };
  }
  // HTML メディア要素 (BGM 等) の列挙。fesConcert のタイミングゲージが
  // AudioContext でなく <audio> の currentTime に同期している可能性の
  // 切り分け用 (メディア時計はこれまでのゲート対象外だった)。
  function findMedia() {
    const els = safe(function () {
      return Array.prototype.slice.call(document.querySelectorAll('audio,video'));
    }, []);
    return els.map(function (el) {
      return {
        tag: safe(function () { return el.tagName; }, null),
        currentTime: safe(function () { return round2(el.currentTime); }, null),
        duration: safe(function () { return round2(el.duration); }, null),
        paused: safe(function () { return !!el.paused; }, null),
        playbackRate: safe(function () { return el.playbackRate; }, null),
        loop: safe(function () { return !!el.loop; }, null),
        src: safe(function () {
          return trunc(el.currentSrc || el.src || '', 80);
        }, null),
      };
    });
  }
  function findMediaEls() {
    return safe(function () {
      return Array.prototype.slice.call(document.querySelectorAll('audio,video'));
    }, []);
  }
  function setMediaRate(x) {
    const rate = typeof x === 'number' && isFinite(x) && x > 0 ? x : 1;
    const els = findMediaEls();
    els.forEach(function (el) {
      safe(function () { el.playbackRate = rate; });
    });
    log('media playbackRate -> ' + rate + ' (elements=' + els.length + ')');
    return findMedia();
  }
  function freeze() {
    frameGate.frozen = true;
    frameGate.stepBudget = 0;
    log('frame freeze (held callbacks=' + frameGate.pending.size + ')');
    return frameState();
  }
  function thaw() {
    frameGate.frozen = false;
    frameGate.stepBudget = 0;
    // フリーズ中に溜まった仮想タイマーを1回ずつ発火する
    flushHeldTimers();
    log('frame thaw');
    return frameState();
  }
  function stepFrames(n) {
    n = Math.max(1, Math.min(600, (n | 0) || 1));
    if (!frameGate.frozen) freeze();
    frameGate.stepBudget += n;
    return frameState();
  }
  function setSpeed(x) {
    // 本命はゲート側の間引き (上の framePump)。ticker.shared.speed は
    // ticker 駆動の部品 (AnimatedSprite 等) にだけ効くので併せて設定する。
    const gx = typeof x === 'number' && isFinite(x) && x > 0 ? Math.min(1, x) : 1;
    frameGate.speed = gx;
    frameGate.speedAcc = 0;
    const t = pixiTicker();
    if (t) safe(function () { t.speed = x; });
    log('gate speed -> ' + gx + ' (ticker speed also set: ' + !!t + ')');
    return gx;
  }
  function buildWrappedDate() {
    const NativeDate = frameGate.nativeDateCtor;
    function WrappedDate() {
      const args = Array.prototype.slice.call(arguments);
      if (!(this instanceof WrappedDate)) {
        return new NativeDate(virtualDateNow()).toString();
      }
      if (args.length === 0) return Reflect.construct(NativeDate, [virtualDateNow()]);
      return Reflect.construct(NativeDate, args);
    }
    WrappedDate.now = virtualDateNow;
    WrappedDate.parse = NativeDate.parse;
    WrappedDate.UTC = NativeDate.UTC;
    WrappedDate.prototype = NativeDate.prototype;
    return WrappedDate;
  }
  function setClock(opts) {
    opts = opts || {};
    if (opts.perf !== undefined) {
      frameGate.perfVirtual = !!opts.perf;
      safe(function () {
        const proto = Object.getPrototypeOf(performance);
        if (frameGate.perfVirtual) {
          performance.now = virtualPerfNow;
          if (frameGate.nativePerfProtoNow && proto) proto.now = virtualPerfNow;
        } else {
          if (frameGate.nativePerfNow) performance.now = frameGate.nativePerfNow;
          if (frameGate.nativePerfProtoNow && proto) {
            proto.now = frameGate.nativePerfProtoNow;
          }
        }
      });
    }
    if (opts.date !== undefined) {
      frameGate.dateVirtual = !!opts.date;
      safe(function () {
        if (frameGate.dateVirtual) {
          if (!frameGate.wrappedDate) frameGate.wrappedDate = buildWrappedDate();
          window.Date = frameGate.wrappedDate;
        } else if (frameGate.nativeDateCtor) {
          window.Date = frameGate.nativeDateCtor;
        }
      });
    }
    if (opts.audio !== undefined) frameGate.audioVirtual = !!opts.audio;
    log('clock: performance.now=' + (frameGate.perfVirtual ? 'virtual' : 'native') +
      ' Date=' + (frameGate.dateVirtual ? 'virtual' : 'native') +
      ' Audio=' + (frameGate.audioVirtual ? 'virtual' : 'native'));
    return frameState();
  }
  // AudioContext.currentTime の仮想化 (生成を捕まえて各インスタンスに
  // 仮想ゲッターを被せる)。タイミング系が BGM の時計に同期している
  // 場合の対策で、setClock({audio:true}) のときだけ仮想側に切り替わる。
  function patchAudioInstance(inst) {
    const base = {
      realAtCreate: safe(function () { return inst.currentTime; }, 0),
      nativeAtCreate: perfNow(),
      vAtCreate: frameGate.vTime,
    };
    safe(function () {
      Object.defineProperty(inst, 'currentTime', {
        configurable: true,
        get: function () {
          if (frameGate.audioVirtual) {
            return base.realAtCreate + (frameGate.vTime - base.vAtCreate) / 1000;
          }
          return base.realAtCreate + (perfNow() - base.nativeAtCreate) / 1000;
        },
      });
    });
    return inst;
  }
  function wrapAudioCtor(name) {
    const Orig = safe(function () { return window[name]; }, null);
    if (typeof Orig !== 'function' || Orig.__scProbeWrapped) return;
    function WrappedAC() {
      return patchAudioInstance(
        Reflect.construct(Orig, Array.prototype.slice.call(arguments)));
    }
    WrappedAC.prototype = Orig.prototype;
    WrappedAC.__scProbeWrapped = true;
    safe(function () { window[name] = WrappedAC; });
  }
  wrapAudioCtor('AudioContext');
  wrapAudioCtor('webkitAudioContext');
  window.__scTime = {
    version: VERSION,
    freeze: freeze,
    thaw: thaw,
    step: stepFrames,
    setSpeed: setSpeed,
    setClock: setClock,
    setTimerGate: setTimerGate,
    setMediaRate: setMediaRate,
    state: frameState,
    errors: errors,
  };

  window.addEventListener('keydown', function (e) {
    if (e.altKey && e.shiftKey && (e.key === 'F' || e.key === 'f')) {
      if (frameGate.frozen) { thaw(); } else { freeze(); }
    }
  });

  log('installed v' + VERSION + ' (time control separated from sc-probe)');
})();
