// sc-battle 雛形の検証ハーネス: __scProbe をスタブ化し、骨組み
// (ロード / start / ループが回る / stop / プローブ無しエラー) だけを
// assert する。戦略は雛形には含まれないので検証対象外。
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert';

const src = readFileSync(new URL('../shinycolors-battle.user.js', import.meta.url), 'utf8');

class FakeElement {
  constructor(tag) { this.tagName = tag; this.children = []; this.style = {}; }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener() {}
}

function makeSandbox(withProbe, withTree = true) {
  const taps = [];
  let snapshotCalls = 0;
  let withTreeCalls = 0;
  const snap = {
    buttons: [], candidates: [], texts: [], images: [],
    coordinate: { logical: { width: 1136, height: 640 } },
  };
  const snapTree = Object.assign({}, snap, {
    tree: { path: '(render-hook root)', ctor: 'Container', children: [] },
  });
  const sandbox = {
    console, setInterval, clearInterval, setTimeout, Date,
    document: {
      body: new FakeElement('body'),
      createElement: (tag) => new FakeElement(tag),
      addEventListener() {},
    },
  };
  sandbox.window = sandbox;
  sandbox.unsafeWindow = sandbox;
  if (withProbe) {
    sandbox.__scProbe = {
      version: '0.13.6',
      getConsole: () => ({ log: () => {} }),
      snapshot() { snapshotCalls++; return snap; },
      tap(target) { taps.push(target); return Promise.resolve({ changed: true }); },
    };
    if (withTree) {
      sandbox.__scProbe.snapshotWithTree = () => {
        withTreeCalls++;
        return snapTree;
      };
    }
  }
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return {
    sandbox, taps,
    getSnapshotCalls: () => snapshotCalls,
    getWithTreeCalls: () => withTreeCalls,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 骨組み: start でループが回り、stop で止まる ---------------------------
{
  const { sandbox, taps, getSnapshotCalls, getWithTreeCalls } = makeSandbox(true);
  assert.equal(sandbox.__scBattle.version, '0.1.0');
  const st0 = sandbox.__scBattle.start({ pollMs: 30 });
  assert.equal(st0.running, true, 'start で実行中になる');
  await sleep(160);
  assert.ok(getWithTreeCalls() >= 3, 'ループが snapshotWithTree を取り続けている');
  assert.equal(getSnapshotCalls(), 0, 'snapshotWithTree がある間は snapshot は使わない');
  assert.ok(sandbox.__scBattle.status().ticks >= 3, 'ticks が数えられている');
  assert.equal(taps.length, 0, '雛形なのでタップは送られない');
  const st1 = sandbox.__scBattle.stop('テスト');
  assert.equal(st1.running, false, 'stop で止まる');
  assert.equal(st1.stopReason, 'テスト');
  const calls = getWithTreeCalls();
  await sleep(90);
  assert.equal(getWithTreeCalls(), calls, '停止後は snapshot を取らない');
  console.log('ok: 骨組み start/loop/stop');
}

// ---- snapshotWithTree が無いプローブでは snapshot() にフォールバック -------
{
  const { sandbox, getSnapshotCalls } = makeSandbox(true, false);
  sandbox.__scBattle.start({ pollMs: 30 });
  await sleep(120);
  assert.ok(getSnapshotCalls() >= 3, 'fallback: snapshot() でループが回る');
  sandbox.__scBattle.stop();
  console.log('ok: フォールバック');
}

// ---- 時間上限で自動停止する -------------------------------------------------
{
  const { sandbox } = makeSandbox(true);
  sandbox.__scBattle.start({ pollMs: 30, maxMinutes: 0.001 });
  await sleep(150);
  const st = sandbox.__scBattle.status();
  assert.equal(st.running, false, '時間上限で自動停止する');
  assert.ok(String(st.stopReason).includes('時間上限'));
  console.log('ok: 時間上限');
}

// ---- __scProbe が無い環境では開始せずエラーにする --------------------------
{
  const { sandbox } = makeSandbox(false);
  const st = sandbox.__scBattle.start();
  assert.equal(st.running, false, 'noprobe: 実行中にならない');
  assert.ok(st.log.some((l) => l.msg.includes('__scProbe')),
    'noprobe: エラーがログに残る');
  console.log('ok: プローブ無し');
}

console.log('ALL BATTLE TESTS PASSED');
