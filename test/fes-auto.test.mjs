// sc-fes の tick 実行の検証: 合成スナップを台本にタップ列と周回を確認する。
// node --test test/fes-auto.test.mjs
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert';
import vm from 'node:vm';

const src = readFileSync(new URL('../shinycolors-fes.user.js', import.meta.url), 'utf8');

class El {
  constructor() { this.style = {}; this.children = []; this.textContent = ''; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}

function makeWorld() {
  const world = {
    snap: { images: [], texts: [], buttons: [] },
    taps: [],
    timers: [],
  };
  const sandbox = {
    __scProbe: {
      contexts: [],
      setContexts(c) { this.contexts = c; },
      getConsole: () => ({ log: () => {} }),
      snapshotWithTree: () => world.snap,
      snapshot: () => world.snap,
      tap: (target) => {
        world.taps.push(typeof target === 'string' ? target : { x: target.x, y: target.y });
        return Promise.resolve({ changed: true });
      },
      // シーケンサのモック: {tap: '名前'} ステップをタップとして記録する
      run: (flow) => {
        for (const step of [].concat(flow || [])) {
          if (step && step.tap) world.taps.push(step.tap);
        }
        return Promise.resolve({});
      },
    },
    document: {
      body: new El(),
      createElement: () => new El(),
      addEventListener() {},
      getElementById: () => null,
    },
    setTimeout: (fn, ms) => { world.timers.push({ fn, ms }); return world.timers.length; },
    clearTimeout() {},
    Date, console,
  };

  // HLUI の偽物: writeUi / pushUi の意味論だけ再現し、内容を保持する
  world.hluiTabs = {};
  class FakeTab {
    constructor(name) { this.name = name; this.content = []; this.closed = false; }
    _section(id) { return this.content.find((n) => n && n.id === id && Array.isArray(n.section)); }
    writeUi(contents, id) {
      const items = JSON.parse(JSON.stringify(contents));
      if (!id || id === 'root') { this.content = items; return true; }
      const node = this._section(id);
      if (!node) return false;
      node.section = items; return true;
    }
    pushUi(contents, id) {
      const items = JSON.parse(JSON.stringify(contents));
      if (!id || id === 'root') { this.content.push(...items); return true; }
      const node = this._section(id);
      if (!node) return false;
      node.section.push(...items); return true;
    }
    state() { return this.closed; }
  }
  sandbox.__scHLUI = { Tab: (name) => (world.hluiTabs[name] = new FakeTab(name)) };
  sandbox.window = sandbox;
  sandbox.unsafeWindow = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  world.fes = sandbox.__scFes;
  // 1 tick 分進める: poll (700ms) の sleep を 1 つ解放し、内部 sleep も流す
  world.tick = async () => {
    const i = world.timers.findIndex((t) => t.ms === 700);
    assert.ok(i >= 0, 'poll sleep が積まれている');
    const [t] = world.timers.splice(i, 1);
    t.fn();
    for (let guard = 0; guard < 50; guard++) {
      await new Promise((r) => setImmediate(r));
      const rest = world.timers.filter((x) => x.ms !== 700);
      if (!rest.length) break;
      world.timers = world.timers.filter((x) => x.ms === 700);
      for (const x of rest) x.fn();
    }
    await new Promise((r) => setImmediate(r));
  };
  return world;
}

const topSnap = (tickets) => ({
  scene: { path: '/fesTop' },
  texts: [{ text: tickets + '/20' }, { text: '11,347pt' }],
  images: [],
  buttons: [{ name: 'fesStartButton' }],
});
const menuSnap = () => ({
  scene: { path: '/fesTop' },
  texts: [{ text: '15/20' }],
  images: [],
  buttons: [{ name: 'fesStartButton' }, { name: 'fesMatchButton' }],
});
const diffSnap = () => ({
  scene: { path: '/fesTop' },
  texts: [{ text: 'グレードフェスの難易度を選択してください' }, { text: '16/20' }],
  images: [{ file: 'difficulty_button_easy.png' }],
  buttons: [
    { name: null, texture: 'difficulty_button_easy.png@1,1,10x10', center: { x: 274.5, y: 319.5 } },
    { name: null, texture: 'difficulty_button_normal.png@1,1,10x10', center: { x: 546.5, y: 321.5 } },
    { name: null, texture: 'difficulty_button_hard.png@1,1,10x10', center: { x: 816.5, y: 321.5 } },
  ],
});
const readySnap = () => ({
  scene: { path: '/fesReady' },
  texts: [{ text: '16/20' }],
  images: [],
  buttons: [{ name: 'nextButton' }],
});
const battleSnap = () => ({
  scene: { path: '/fesMatchConcert' },
  texts: [],
  images: [],
  buttons: [],
});
async function ticks(w, snap, n) {
  w.snap = snap;
  for (let i = 0; i < n; i++) await w.tick();
}

test('A: fesTop → 難易度(hard) → Ready → 対戦 → fesTop で 1 周回し、maxLoops で停止する', async () => {
  const w = makeWorld();
  w.fes.start({ maxLoops: 1 });
  await ticks(w, topSnap(15), 3); // 参加メニュー (cool 2 を消化)
  await ticks(w, menuSnap(), 3); // グレードフェス選択
  await ticks(w, diffSnap(), 3); // 難易度 hard
  await ticks(w, readySnap(), 8); // テンション決定 → ライブ開始 (cool 3 間隔で 2 回)
  await ticks(w, battleSnap(), 2); // 対戦中は何もしない
  await ticks(w, topSnap(14), 1); // 戻って周回カウント → 上限で停止
  assert.deepEqual(w.taps, ['fesStartButton', 'fesMatchButton', 'consumeMultipleTicketsButton', { x: 816.5, y: 321.5 }, 'nextButton', 'nextButton']);
  assert.equal(w.fes.status().loops, 1, 'A: 1 周回');
  assert.equal(w.fes.status().running, false, 'A: maxLoops で停止');
  assert.ok(w.fes.status().stopReason.includes('周回数上限'), 'A: 停止理由');
});

test('B: 参加権が 0 なら開始せず停止する', async () => {
  const w = makeWorld();
  w.fes.start();
  await ticks(w, topSnap(0), 1);
  assert.deepEqual(w.taps, []);
  assert.equal(w.fes.status().running, false, 'B: 停止');
  assert.ok(w.fes.status().stopReason.includes('参加権が尽きた'), 'B: 停止理由');
});

test('C: 進行中のフェスがある画面では触らずに停止する', async () => {
  const w = makeWorld();
  w.fes.start();
  const snap = topSnap(15);
  snap.texts.push({ text: '進行中のフェスがあります' });
  await ticks(w, snap, 1);
  assert.deepEqual(w.taps, []);
  assert.equal(w.fes.status().running, false, 'C: 停止');
});

test('D: HLUI の state / log セクション (state は差し替え、log は blog が積む)', async () => {
  const w = makeWorld();
  w.fes.start();
  const tab = w.hluiTabs['sc-fes'];
  assert.ok(tab, 'D: HLUI タブが作られる');
  const state = tab.content.find((n) => n.id === 'state');
  const log = tab.content.find((n) => n.id === 'log');
  assert.ok(state && Array.isArray(state.section), 'D: state セクションがある');
  assert.ok(log && Array.isArray(log.section), 'D: log セクションがある');
  assert.ok(log.section.some((n) => typeof n.text === 'string' && n.text.includes('開始')), 'D: blog (開始) が log に積まれる');
  w.fes.stop();
});

test('E: sessionStorage の合図があればフェス画面で自動開始する (startFes の画面遷移受け渡し)', () => {
  const timers = [];
  const store = { 'sc-fes-autostart': JSON.stringify({ difficulty: 'normal', maxLoops: 3 }) };
  const sandbox = {
    __scProbe: {
      getConsole: () => ({ log: () => {} }),
      snapshotWithTree: () => ({ images: [], texts: [], buttons: [] }),
      snapshot: () => ({ images: [], texts: [], buttons: [] }),
      tap: () => Promise.resolve({ changed: true }),
    },
    document: {
      body: new El(),
      createElement: () => new El(),
      addEventListener() {},
      getElementById: () => null,
    },
    sessionStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    location: { pathname: '/fesTop' },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout() {},
    Date, console,
  };
  sandbox.window = sandbox;
  sandbox.unsafeWindow = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  assert.equal(store['sc-fes-autostart'], undefined, 'E: 合図が消費される');
  const t = timers.find((x) => x.ms === 3000);
  assert.ok(t, 'E: 自動開始タイマ (3000ms) が積まれる');
  t.fn();
  assert.equal(sandbox.__scFes.status().running, true, 'E: 自動開始する');
  assert.equal(sandbox.__scFes.config.difficulty, 'normal', 'E: 引数 (difficulty) が引き継がれる');
  assert.equal(sandbox.__scFes.config.maxLoops, 3, 'E: 引数 (maxLoops) が引き継がれる');
  sandbox.__scFes.stop();
});
