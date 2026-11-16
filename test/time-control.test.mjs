// shinycolors-time-control.user.js のモック検証
// 本体プローブから分離した時間操作スクリプト単体のテスト。
// 実行: node test/time-control.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../shinycolors-time-control.user.js', import.meta.url), 'utf8');

let nativeTime = 0;
let nativeRafId = 0;
const nativeRafQueue = new Map();

const sandbox = {
  console,
  document: { querySelectorAll: () => [] },
  location: { href: 'https://shinycolors.enza.fun/' },
  performance: { now: () => nativeTime },
  requestAnimationFrame: (cb) => {
    const id = ++nativeRafId; nativeRafQueue.set(id, cb); return id;
  },
  cancelAnimationFrame: (id) => { nativeRafQueue.delete(id); },
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(id),
  addEventListener: () => {},
  __pumpNative: (advanceMs) => {
    nativeTime += advanceMs || 16.7;
    const cbs = Array.from(nativeRafQueue.values());
    nativeRafQueue.clear();
    cbs.forEach((cb) => cb(nativeTime));
    return nativeTime;
  },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: 'time-control.user.js' });

assert.ok(sandbox.__scTime, '__scTime が公開される');
assert.equal(sandbox.__scTime.state().gateInstalled, true, 'gate: インストール済み');
assert.equal(sandbox.__scTime.state().perfVirtual, true, 'clock: perf 仮想化は既定 ON');
assert.equal(sandbox.__scTime.state().dateVirtual, true,
  'clock: Date 包摂は document-start から既定 ON (参照捕捉対策)');
assert.equal(sandbox.__scTime.state().timerGate, true, 'timer: タイマーゲートは既定 ON');

// rAF ゲート: ライブでは仮想タイムスタンプで配信される
let stamps = [];
sandbox.requestAnimationFrame(function loop(ts) {
  stamps.push(ts);
  sandbox.requestAnimationFrame(loop);
});
sandbox.__pumpNative(16.7);
sandbox.__pumpNative(16.7);
assert.equal(stamps.length, 2, 'gate: ライブでは毎フレーム配信');
assert.ok(stamps[1] > stamps[0], 'gate: 仮想時刻が進む');

// フリーズ: 配信が止まり、performance.now / Date も止まる
sandbox.__scTime.freeze();
const perfFrozen = sandbox.performance.now();
const dateFrozen = vm.runInContext('new Date().getTime()', sandbox);
sandbox.__pumpNative(100);
sandbox.__pumpNative(100);
assert.equal(stamps.length, 2, 'gate: フリーズ中は配信されない');
assert.equal(sandbox.performance.now(), perfFrozen, 'clock: perf はフリーズで止まる');
assert.equal(vm.runInContext('new Date().getTime()', sandbox), dateFrozen,
  'clock: new Date().getTime() もフリーズで止まる');
assert.ok(Math.abs(vm.runInContext('Date.now()', sandbox) - dateFrozen) <= 1,
  'clock: Date.now と getTime が一致する');
assert.equal(vm.runInContext('new Date(0).getTime()', sandbox), 0,
  'clock: 引数つき Date は素通し');

// ステップ: 1フレームだけ進む (仮想時刻は 1000/60 進む)
sandbox.__scTime.step(1);
sandbox.__pumpNative(50);
assert.equal(stamps.length, 3, 'gate: step(1) で1フレームだけ配信');
assert.ok(Math.abs(stamps[2] - stamps[1] - 1000 / 60) < 0.01,
  'gate: step の仮想時刻は 1/60 秒進む');
sandbox.__scTime.thaw();

// タイマーゲート: ライブでは仮想期日に発火、フリーズでは止まる
let tLive = 0;
sandbox.setTimeout(() => { tLive++; }, 50);
sandbox.__pumpNative(16.7);
sandbox.__pumpNative(16.7);
sandbox.__pumpNative(16.7);
sandbox.__pumpNative(16.7);
assert.equal(tLive, 1, 'timer: ライブでは仮想期日に発火する');

let tFrozen = 0;
sandbox.__scTime.freeze();
sandbox.setTimeout(() => { tFrozen++; }, 50);
sandbox.__pumpNative(50);
sandbox.__pumpNative(50);
assert.equal(tFrozen, 0, 'timer: フリーズ中はタイマーが止まる');
sandbox.__scTime.thaw();
sandbox.__pumpNative(16.7);
assert.equal(tFrozen, 1, 'timer: 解凍後に発火する');

// メディア: 要素が無ければ空で返る
assert.equal(sandbox.__scTime.setMediaRate(0.5).length, 0, 'media: 要素なしは空配列');

console.log('TIME-CONTROL TESTS PASSED');
