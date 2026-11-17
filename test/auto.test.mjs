// shinycolors-auto.user.js (セミオート) のモック検証
//   1. produce-talk + vovida3 で選択肢タップとコミュ送りが走る
//   2. battle の start/stop は遷移時だけ呼ばれる
//   3. tick 実行中は次 tick が割り込まない (直列化)
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../shinycolors-auto.user.js', import.meta.url), 'utf8');

class El {
  constructor() { this.style = {}; this.children = []; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}

const active = new Set();       // 'ctx:<name>' / 'img:<file>'
const runCalls = [];
const tapCalls = [];
const timeoutCbs = [];
let runImpl = () => Promise.resolve({ status: 'done' });
const battle = {
  running: false, starts: 0, stops: 0,
  start() { this.starts++; this.running = true; },
  stop() { this.stops++; this.running = false; },
  status() { return { running: this.running }; },
};
let intervalCb = null;

const sandbox = {
  __scProbe: {
    contexts: null,
    getConsole: () => ({ log: () => {} }),
    evalConditions(conds) {
      return conds.every((c) => {
        if (c.hasContext) return active.has('ctx:' + c.hasContext);
        if (c.image) return active.has('img:' + c.image);
        return false;
      });
    },
    run(flow) { runCalls.push(flow); return runImpl(flow); },
    tap(pt) { tapCalls.push(pt); return Promise.resolve({ changed: false }); },
    snapshotWithTree() { return { images: [], texts: [], buttons: [] }; },
    snapshot() { return { images: [], texts: [], buttons: [] }; },
  },
  __scBattle: battle,
  document: {
    body: new El(),
    createElement: () => new El(),
    addEventListener() {},
  },
  setInterval(cb) { intervalCb = cb; return 1; },
  clearInterval() {},
  setTimeout(cb) { timeoutCbs.push(cb); return timeoutCbs.length; },
  clearTimeout() {},
  Date, console,
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

const flush = async () => {
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
};

assert.ok(sandbox.__scAuto, '__scAuto が公開されている');
assert.ok(Array.isArray(sandbox.__scProbe.contexts), 'contexts が登録されている');
sandbox.__scAuto.start();
assert.equal(typeof intervalCb, 'function', 'ループが開始する');

// 1. コミュ送り + vovida3 選択肢
active.clear();
active.add('ctx:produce-talk');
active.add('ctx:produce-talk-vovida3');
intervalCb();
await flush();
assert.ok(runCalls.some((f) => f[0] && f[0].tapImage === 'icon_status_l_dance.png'),
  'vovida3: icon_status_l_dance.png をタップする (彼の現行指定)');
assert.ok(tapCalls.some((p) => p.x === 1 && p.y === 500),
  'コミュ送り: 前進タップが走る');
console.log('ok: コミュ送り + vovida3');

// 2. battle 遷移ガード
active.clear();
active.add('ctx:battle');
intervalCb(); await flush();
intervalCb(); await flush();
assert.equal(battle.starts, 1, 'battle: 滞在中は start 1回だけ');
active.clear();
intervalCb(); await flush();
intervalCb(); await flush();
assert.equal(battle.stops, 1, 'battle: 離脱時に stop 1回だけ');
console.log('ok: battle 遷移ガード');

// 3. 直列化: run が終わるまで次 tick は入らない
let release;
runImpl = () => new Promise((res) => { release = res; });
active.clear();
active.add('ctx:okneed');
const runsBefore = runCalls.length;
intervalCb();
intervalCb();   // busy のはずで弾かれる
await flush();
assert.equal(runCalls.length, runsBefore + 1, '直列化: 実行中は次 tick が入らない');
release({ status: 'done' });
await flush();
intervalCb();
await flush();
assert.equal(runCalls.length, runsBefore + 2, '直列化: 完了後は次 tick が入る');
console.log('ok: tick 直列化');

sandbox.__scAuto.stop();
console.log('AUTO TESTS PASSED');
