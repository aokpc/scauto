// gauge-watch.js の検証ハーネス: gauge.txt と同じ構造のモックツリーで
// 初期値の一致、途中変更の検出、照準移動の検出を確認する。実ゲームには接続しない。
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert';

const src = readFileSync(new URL('../gauge-watch.js', import.meta.url), 'utf8');

// gauge.txt の値
const WIDTHS = {
  gaugeGood2: 314, gaugePerfect: 221.89, gaugeGood: 212.62,
  gaugeNormal: 144.64, gaugeMiss: 73.57,
};

class MockNode {
  constructor(name, bounds, global) {
    this.name = name;
    this.children = [];
    this._bounds = bounds || null;
    this._global = global || null;
  }
  getBounds() { return this._bounds; }
  getGlobalPosition() { return this._global; }
}

function buildTree() {
  const bars = Object.keys(WIDTHS).map((name, i) => {
    const isMiss = name === 'gaugeMiss';
    const bar = new MockNode(name,
      { x: isMiss ? 479.5 : 480.5, y: isMiss ? 429.5 : 430.5,
        width: isMiss ? 314 : 312, height: isMiss ? 36 : 34 });
    const mask = new MockNode(null,
      { x: isMiss ? 479.5 : 480.5, y: isMiss ? 429.5 : 430.5,
        width: WIDTHS[name], height: 36 });
    bar.children = [mask];
    return { bar, mask };
  });
  const gauges = new MockNode('gauges',
    { x: 479.5, y: 429.5, width: 313, height: 36 });
  gauges.children = bars.map((b) => b.bar);
  const reticle = new MockNode(null, null, { x: 500, y: 447 });
  const timingGroup = new MockNode('timingGaugeGroup');
  timingGroup.children = [new MockNode(), new MockNode(), new MockNode(), reticle];
  const layer11 = new MockNode();
  layer11.children = [new MockNode(), new MockNode(), gauges];
  const inner = new MockNode();
  inner.children = Array.from({ length: 13 }, () => new MockNode());
  inner.children[11] = layer11;
  inner.children[12] = timingGroup;
  const outer = new MockNode();
  outer.children = [inner];
  const root = new MockNode();
  root.children = [outer];
  return { root, bars, reticle };
}

function makeSandbox() {
  const { root, bars, reticle } = buildTree();
  const logs = [];
  let tableRows = null;
  const sandbox = {
    console: {
      log: (...a) => {
        logs.push(a.map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(' '));
      },
      table: (rows) => { tableRows = rows; },
    },
    setTimeout, clearTimeout, Date,
  };
  sandbox.window = sandbox;
  sandbox.__scProbe = { state: { pixi: { lastRoot: root } } };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { sandbox, logs, getTable: () => tableRows, bars, reticle };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 初期値が gauge.txt と完全一致し、perfect 窓が出る ----------------------
{
  const { sandbox, logs, getTable } = makeSandbox();
  sandbox.gaugeWatch(1);
  await sleep(1500);
  const rows = getTable();
  assert.ok(rows && rows.length >= 4, 'gauge-watch: サンプルが取れる');
  const first = rows[0];
  for (const [name, w] of Object.entries(WIDTHS)) {
    assert.equal(first[name], w, `gauge-watch: 初期値 ${name} = ${w}`);
  }
  const joined = logs.join('\n');
  assert.ok(joined.includes('693.12') && joined.includes('702.39'),
    'gauge-watch: perfect 窓 693.12〜702.39 が出る');
  assert.ok(joined.includes('9.27'), 'gauge-watch: perfect 窓の幅 9.27px');
  assert.ok(joined.includes('マスク幅は不変'),
    'gauge-watch: 変化なしなら不変と報告する');
  console.log('ok: 初期値完全一致 + perfect 窓');
}

// ---- 途中でマスク幅と照準が変わると検出できる -------------------------------
{
  const { sandbox, logs, bars, reticle } = makeSandbox();
  sandbox.gaugeWatch(1);
  await sleep(300);
  bars[1].mask._bounds = { ...bars[1].mask._bounds, width: 200 };
  reticle._global = { x: 700, y: 447 };
  await sleep(1200);
  const joined = logs.join('\n');
  assert.ok(joined.includes('マスク幅が動いた'),
    'gauge-watch: マスク幅の変化を検出する');
  assert.ok(joined.includes('21.89'),
    'gauge-watch: gaugePerfect の変化量 21.89px が出る');
  assert.ok(joined.includes('"reticleX":{"min":500,"max":700,"moved":200}'),
    'gauge-watch: 照準の移動 (500→700) を拾う');
  console.log('ok: 途中変更・照準移動の検出');
}

console.log('ALL GAUGE-WATCH TESTS PASSED');
