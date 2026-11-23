// shinycolors-tools.user.js の startBattle ツールのモック検証。
// 特化 (mode) が battleUtil に設定されること (未設定だと既定値 2=Da のまま
// planTarget が組まれ、流行1位が Vi でも Da 審査員を狙ってしまう)。
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const src = fs.readFileSync(new URL('../shinycolors-tools.user.js', import.meta.url), 'utf8');

function makeWorld() {
  const battle = {
    config: { gamemode: 0, plan: 'auto', trend: null },
    battleUtil: { mode: 2 }, // BattleUtil の既定値 (Da)
    started: 0,
    stopped: 0,
    start() { this.started++; },
    stop() { this.stopped++; },
  };
  const probe = { tools: {} };
  const sandbox = { __scProbe: probe, __scBattle: battle, console };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { battle, tools: probe.tools };
}

test('startBattle: mode 引数が battleUtil.mode に設定される', async () => {
  const w = makeWorld();
  assert.equal(typeof w.tools.startBattle, 'function');
  await w.tools.startBattle({ args: { start: true, gamemode: 'produce', plan: 'auto', mode: 'visual' } });
  assert.equal(w.battle.battleUtil.mode, 3);
  assert.equal(w.battle.config.gamemode, 0);
  assert.equal(w.battle.config.plan, 'auto');
  assert.equal(w.battle.started, 1);
});

test('startBattle: mode=dance / gamemode=fes', async () => {
  const w = makeWorld();
  await w.tools.startBattle({ args: { start: true, gamemode: 'fes', plan: 'trend1', mode: 'dance' } });
  assert.equal(w.battle.battleUtil.mode, 2);
  assert.equal(w.battle.config.gamemode, 1);
  assert.equal(w.battle.config.plan, 'trend1');
});

test('startBattle: start=false では止めるだけ', async () => {
  const w = makeWorld();
  const r = await w.tools.startBattle({ args: { start: false } });
  assert.equal(w.battle.stopped, 1);
  assert.equal(w.battle.started, 0);
  assert.deepEqual(r, { stop: 'start=false' });
});
