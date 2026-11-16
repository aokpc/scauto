// roulette-watch.js の検証ハーネス: 実スナップショットと同じ構造の
// モック __scProbe で、速度計測・フレーム内パネル判定・減速検出・
/// 終了条件を確認する。実ゲームには接続しない。
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert';

const src = readFileSync(new URL('../roulette-watch.js', import.meta.url), 'utf8');

// 実スナップショット (2026-11-14 09:59:40 fes) の値
const PATTERN = 'bGGbGbGGbGbGbbbbbbGb'; // fes, good 8/20
const PANEL_W = 234;
const PANEL0_X0 = -981.5; // 1枚目のスナップショット時点のパネル0中心 x
const FRAME_X = 568;

function makeProbe({ speedFn, disappearAfterMs = null, hasRoulette = true }) {
  const startedAt = Date.now();
  let dist = 0; // 左へ進んだ累積距離 px
  let lastT = 0;
  function advance() {
    const t = (Date.now() - startedAt) / 1000;
    const dt = Math.max(0, t - lastT);
    dist += speedFn(t) * dt;
    lastT = t;
    return t;
  }
  return {
    getConsole() { return this._console; },
    snapshot() {
      if (!hasRoulette) return { semanticEvents: [], images: [] };
      return {
        semanticEvents: [{
          path: '(render-hook root)/0/0/12',
          name: null,
          events: ['end', 'judgeMemorySkillRoulette', 'decideResult'],
        }],
        images: [{
          file: 'memory_select_frame.png',
          path: '(render-hook root)/0/0/12/5',
          center: { x: FRAME_X, y: 320 },
        }],
      };
    },
    imagesUnderDetailed(path) {
      const t = advance();
      if (path !== '(render-hook root)/0/0/12/3') return [];
      if (disappearAfterMs !== null && (Date.now() - startedAt) >= disappearAfterMs) return [];
      const out = [];
      for (let i = 0; i < 20; i++) {
        const kind = PATTERN[i] === 'G' ? 'good' : 'bad';
        out.push({
          file: `images/content/characters/memory_roulette_${kind}/026.png`,
          path: `(render-hook root)/0/0/12/3/${i}`,
          center: { x: PANEL0_X0 + i * PANEL_W - dist, y: 320 },
        });
      }
      return out;
    },
  };
}

function makeSandbox(probe) {
  const logs = [];
  let tableRows = null;
  const sandbox = {
    console: {
      log: (...a) => { logs.push(a.map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(' ')); },
      table: (rows) => { tableRows = rows; },
    },
    setTimeout, clearTimeout, Date,
  };
  sandbox.window = sandbox;
  sandbox.__scProbe = probe;
  probe._console = sandbox.console;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { sandbox, logs, getTable: () => tableRows };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 1. 等速: 速度・パターン・フレーム内パネルが実測に近い ------------------
{
  const probe = makeProbe({ speedFn: () => 1500 });
  const { sandbox, getTable } = makeSandbox(probe);
  vm.runInContext('rouletteWatch(1, 50)', sandbox);
  await sleep(1500);
  const last = sandbox.__rouletteWatchLast;
  assert.ok(last, 'summary が残る');
  assert.equal(last.reason, 'timeout');
  assert.equal(last.pattern, PATTERN);
  assert.equal(last.rootPath, '(render-hook root)/0/0/12');
  assert.equal(last.frameX, FRAME_X);
  assert.ok(last.samples >= 10, 'samples=' + last.samples);
  assert.ok(Math.abs(last.meanSpeed - 1500) < 150,
    'meanSpeed=' + last.meanSpeed + ' (期待 1500±150)');
  assert.ok(last.frameTrail.length >= 1, 'frameTrail が記録される');
  assert.equal(last.frameTrail[0].idx, 7, '開始時のフレーム内は #7');
  assert.equal(last.frameTrail[0].result, 'G', '開始時のフレーム内は good');
  assert.ok(Array.isArray(getTable()) && getTable().length === last.samples);
  console.log('ok: constant speed mean=' + last.meanSpeed +
    ' max=' + last.maxSpeed + ' finalFrame=' + JSON.stringify(last.finalFrame));
}

// ---- 2. 減速→停止: stopped で終わり、減速が検出される ----------------------
{
  const probe = makeProbe({ speedFn: (t) => Math.max(0, 1500 * (1 - t / 1.0)) });
  const { sandbox } = makeSandbox(probe);
  vm.runInContext('rouletteWatch(5, 50)', sandbox);
  await sleep(2500);
  const last = sandbox.__rouletteWatchLast;
  assert.ok(last, 'summary が残る');
  assert.equal(last.reason, 'stopped', 'reason=' + last.reason);
  assert.equal(last.decelerating, true,
    'first=' + last.firstThirdMeanSpeed + ' last=' + last.lastThirdMeanSpeed);
  console.log('ok: decelerating first=' + last.firstThirdMeanSpeed +
    ' last=' + last.lastThirdMeanSpeed);
}

// ---- 3. ルーレット消失: ended で早く終わる ---------------------------------
{
  const probe = makeProbe({ speedFn: () => 1500, disappearAfterMs: 300 });
  const { sandbox } = makeSandbox(probe);
  vm.runInContext('rouletteWatch(10, 50)', sandbox);
  await sleep(1200);
  const last = sandbox.__rouletteWatchLast;
  assert.ok(last, 'summary が残る');
  assert.equal(last.reason, 'ended', 'reason=' + last.reason);
  assert.ok(last.samples < 10, 'samples=' + last.samples);
  console.log('ok: disappeared after samples=' + last.samples);
}

// ---- 4. ルーレット無し: null を返して何も測らない --------------------------
{
  const probe = makeProbe({ speedFn: () => 1500, hasRoulette: false });
  const { sandbox, logs } = makeSandbox(probe);
  const ret = vm.runInContext('rouletteWatch(1, 50)', sandbox);
  await sleep(300);
  assert.equal(ret, null);
  assert.equal(sandbox.__rouletteWatchLast, undefined);
  assert.ok(logs.some((l) => l.indexOf('見つかりません') !== -1));
  console.log('ok: no roulette returns null');
}

console.log('roulette-watch: all tests passed');
