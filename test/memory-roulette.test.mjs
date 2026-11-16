// memory-roulette.js のモック検証
//   1. 中央に bad → 流れて good が中央に来たフレームで1回だけ tap される
//   2. ルーレットが途中で消えたら tap せず resolve(false)
//   3. 最初からルーレットが無ければ即 resolve(false)
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../memory-roulette.js', import.meta.url), 'utf8');

const PANEL_W = 234, PANEL_Y = 231, PANEL_H = 178;
const GOOD = 'images/content/characters/memory_roulette_good/026.png';
const BAD = 'images/content/characters/memory_roulette_bad/026.png';

function makeEnv(frameFn) {
  const taps = [];
  let frame = 0;
  let rafCb = null;
  const sandbox = {
    window: {},
    __scProbe: {
      snapshot() {
        const panels = frameFn(frame);
        return {
          coordinate: { logical: { width: 1136, height: 640 } },
          images: panels.map((p) => ({
            file: p.file,
            bounds: { x: p.x, y: PANEL_Y, width: PANEL_W, height: PANEL_H },
            center: { x: p.x + PANEL_W / 2, y: PANEL_Y + PANEL_H / 2 },
          })),
        };
      },
      tap(pt) { taps.push(pt); },
    },
    requestAnimationFrame(cb) { rafCb = cb; },
    console,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return {
    taps,
    fn: sandbox.window.__memoryRoulette,
    // rAF を最大 maxFrames 回まわして Promise の結果を返す
    async run(maxFrames) {
      const promise = sandbox.window.__memoryRoulette();
      for (let i = 0; i < maxFrames; i++) {
        frame = i;
        const cb = rafCb; rafCb = null;
        if (!cb) break;
        cb();
        // resolve 済みか microtask を1回流して確認
        const done = await Promise.race([
          promise.then(() => true), Promise.resolve(false)]);
        if (done) return promise;
      }
      return promise;
    },
  };
}

// ストリップ: 左から [bad, good, bad]、フレームごとに 60px 左へ流れる。
// 初期 offset では bad(2枚目ではなく1枚目)が中央 (568) を覆い、
// 数フレーム後に good が中央に入る配置にする。
// panel i の x = base + i*234 - frame*60。中央568を覆うのは
// frame0: x=400 の bad (400..634) / frame3: good が 400+234-180=454..688 で覆う
{
  const env = makeEnv((frame) => {
    const base = 400 - frame * 60;
    return [
      { file: BAD, x: base },
      { file: GOOD, x: base + PANEL_W },
      { file: BAD, x: base + PANEL_W * 2 },
    ];
  });
  const result = await env.run(30);
  assert.equal(result, true, 'good が中央に来たら resolve(true)');
  assert.equal(env.taps.length, 1, 'tap は1回だけ');
  assert.deepEqual(env.taps[0], { x: 568, y: 320 }, 'tap 座標は画面中央');
  console.log('ok: good が中央で tap');
}

// 中央は bad のまま、途中でルーレットが消える → tap せず false
{
  const env = makeEnv((frame) => {
    if (frame >= 3) return [];
    return [{ file: BAD, x: 450 }, { file: GOOD, x: 450 + PANEL_W }];
  });
  const result = await env.run(30);
  assert.equal(result, false, '消えたら resolve(false)');
  assert.equal(env.taps.length, 0, 'tap しない');
  console.log('ok: 途中で消えたら tap せず終了');
}

// 最初からルーレット無し → 即 false
{
  const env = makeEnv(() => []);
  const result = await env.run(5);
  assert.equal(result, false, '無ければ resolve(false)');
  assert.equal(env.taps.length, 0, 'tap しない');
  console.log('ok: ルーレット無しでは何もしない');
}

console.log('MEMORY-ROULETTE TESTS PASSED');
