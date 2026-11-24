// __scFes.fesState() の検証: 実スナップショット (2026-11-24 VM 実機取得) で確認する。
// node --test test/fes-state.test.mjs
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
const sandbox = {
  __scProbe: {
    contexts: [],
    setContexts(c) { this.contexts = c; },
    getConsole: () => ({ log: () => {} }),
    snapshotWithTree() { return { images: [], texts: [], buttons: [] }; },
    snapshot() { return { images: [], texts: [], buttons: [] }; },
    tap: () => Promise.resolve({ changed: false }),
  },
  document: {
    body: new El(),
    createElement: () => new El(),
    addEventListener() {},
    getElementById: () => null,
  },
  setTimeout: () => 1,
  clearTimeout() {},
  Date, console,
};
sandbox.window = sandbox;
sandbox.unsafeWindow = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

const fesState = sandbox.__scFes.fesState;
assert.equal(typeof fesState, 'function', '__scFes.fesState が公開されている');
function load(name) {
  return JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
}

test('fesTop: top 画面・参加権・スコアが読める', () => {
  const s = fesState(load('fes-top.json'));
  assert.equal(s.screen, 'top');
  assert.equal(s.path, '/fesTop');
  assert.equal(s.tickets, 15);
  assert.equal(s.score, 11347);
  assert.equal(s.inProgress, false);
});

test('難易度ダイアログ: difficulty と判定する', () => {
  const s = fesState(load('fes-difficulty.json'));
  assert.equal(s.screen, 'difficulty');
  assert.equal(s.tickets, 16);
});

test('fesReady: ready と判定する', () => {
  const s = fesState(load('fes-ready.json'));
  assert.equal(s.screen, 'ready');
  assert.equal(s.path, '/fesReady');
});

test('対戦中: battle と判定する', () => {
  const s = fesState(load('fes-pause-deck.json'));
  assert.equal(s.screen, 'battle');
  assert.equal(s.path, '/fesMatchConcert');
});
