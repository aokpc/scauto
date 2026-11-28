// __scStep.stepState() の検証: 実スナップショット (2026-11-23 VM 実機取得) で確認する。
// node --test test/step-state.test.mjs
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert';
import vm from 'node:vm';

const src = readFileSync(new URL('../shinycolors-step.user.js', import.meta.url), 'utf8');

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

const stepState = sandbox.__scStep.stepState;
assert.equal(typeof stepState, 'function', '__scStep.stepState が公開されている');

function load(name) {
  return JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
}

test('home: シーズン・フェイズ・ファンが読める', () => {
  const s = stepState(load('step-produce-home.json'));
  assert.equal(s.screen, 'home');
  assert.equal(s.season, 1);
  assert.equal(s.phase, 'エントリー');
  assert.equal(s.fans, 1);
});

test('schedule: 施設6件・選択中・トラブル率・pt が読める', () => {
  const s = stepState(load('step-schedule.json'));
  assert.equal(s.screen, 'schedule');
  assert.equal(s.facilities.length, 6);
  assert.deepEqual(s.facilities.map((f) => f.name),
    ['vocalLesson', 'danceLesson', 'visualLesson', 'radioWork', 'talkWork', 'magazineWork']);
  assert.equal(s.facilities[0].lv, 1);
  assert.equal(s.selectedSlot, 1);
  assert.equal(s.troubleRate, 0);
  assert.deepEqual(s.growthPts, [0, 0, 0, 0, 0]);
});

test('audition: ジャンル・成功率が読める', () => {
  const s = stepState(load('step-audition-tab.json'));
  assert.equal(s.screen, 'audition');
  assert.equal(s.audition.genre, 1);
  assert.equal(s.audition.favorableGenre, 1);
  assert.equal(s.audition.successRate, 100);
});

test('audition: decisionButton が非アクティブな候補は locked (実機スナップ)', () => {
  const s = stepState(load('step-audition-locked.json')); // S4 / ファン 419,340 / 報酬 185,000 / 成功率 100%
  assert.equal(s.screen, 'audition');
  assert.equal(s.audition.locked, true);
  assert.equal(s.audition.successRate, 100);
  assert.equal(s.audition.fansReward, 185000);
  // 条件のない候補は locked ではない
  assert.equal(stepState(load('step-audition-tab.json')).audition.locked, false);
  assert.equal(stepState(load('step-audition-peek.json')).audition.locked, false);
});

test('audition: 隣の候補が覗いていても主候補 (中央カード) の値を読む (実機スナップ)', () => {
  // 2026-11-25 実機: 左に別候補 (Dance) が覗き、％ テキストが 4 つある状態。
  // 主候補は中央の Visual カードで、成功率 100% / 難易度 1
  const s = stepState(load('step-audition-peek.json'));
  assert.equal(s.screen, 'audition');
  assert.equal(s.audition.genre, 3);
  assert.equal(s.audition.successRate, 100);
  assert.equal(s.audition.difficulty, 1);
  assert.equal(s.audition.fansReward, 2000);
  assert.equal(s.audition.isLive, false);
});

test('growth: pt 残高・行・ステータスが読める', () => {
  const s = stepState(load('step-growth.json'));
  assert.equal(s.screen, 'growth');
  assert.deepEqual(s.growth.pts, [0, 0, 0, 0, 0]);
  const vo = s.growth.rows.find((r) => r.label === 'Vocal＋10');
  assert.ok(vo, 'Vocal＋10 行がある');
  assert.equal(vo.attr, 'vocal');
  assert.equal(vo.cap, false);
  assert.deepEqual(vo.costs, [10, null, null, null, null]);
  const daCap = s.growth.rows.find((r) => r.label === 'Dance上限＋10');
  assert.ok(daCap, 'Dance上限＋10 行がある');
  assert.equal(daCap.cap, true);
  assert.deepEqual(daCap.costs, [null, 10, null, null, null]);
  // 最下段のメンタル行はコスト帯がステータスバーの現在値行と重なる:
  // ステータス値 (150/120/130) を拾わず、本来のコスト (集中力 10) だけを読む
  const me = s.growth.rows.find((r) => r.label === 'メンタル＋10');
  assert.ok(me, 'メンタル＋10 行がある');
  assert.deepEqual(me.costs, [null, null, null, 10, null]);
  const meCap = s.growth.rows.find((r) => r.label === 'メンタル上限＋10');
  assert.ok(meCap, 'メンタル上限＋10 行がある');
  assert.deepEqual(meCap.costs, [null, null, null, 10, null]);
  assert.deepEqual(s.growth.stats, { vocal: 150, dance: 120, visual: 120, mental: 130 });
  assert.deepEqual(s.growth.caps, { vocal: 500, dance: 500, visual: 500, mental: 500 });
  assert.equal(s.sp, 0);
});

test('robustness: 空・null のスナップショットでも例外を投げない', () => {
  assert.equal(stepState(null).screen, null);
  assert.equal(stepState({ images: [], texts: [], buttons: [] }).screen, null);
});
