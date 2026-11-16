// shinycolors-battle.user.js の run1turn ゲート検証 (2026-11-16 彼の更新分)
//   A. skillSelectLayer が非表示なら動かない (lastfail が立つ)
//   B. ゲート失敗直後 1 秒は、条件が揃っても動かない (クールダウン)
//   C. 条件が揃えば skill 経路でアイコン→judge[mode] をタップする
//   D. icon_heart_100 があれば mskill 経路 (tapImage→judge→roulette→閉じタップ)。memory='now' で検証
//   E. memory='la' (デフォルト) では全員在席の序盤は思い出を温存し通常スキルを撃つ
//   F. memory='la' で審査員が1人退場した終盤は思い出を撃つ
//   G. trend + plan='auto': 特化が流3位なら流1審査員を狙う
//   H. plan='spec' なら trend があっても従来どおり judge[mode]
//   I. 予測アピール: 特化ステが高いと特化札が不一致でも同属性札に勝つ
//   J. 予測アピール: ステが平たいと同属性札 (Excellent) が勝つ
//   K. stats が無ければ特化札優先 (従来動作) にフォールバック
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../shinycolors-battle.user.js', import.meta.url), 'utf8');

function node(props = {}) {
  return Object.assign({ children: [], visible: true }, props);
}
function buildTree(layerVisible) {
  const bar = () => node({ bounds: { x: 10, y: 0, width: 50, height: 10 } });
  const judgeInner = (b) => node({ bounds: b, children: [node(), node(), bar()] });
  const judgeList = node({
    children: [
      node({ children: [judgeInner({ x: 0, y: 200, width: 80, height: 40 })] }),
      node({ children: [judgeInner({ x: 100, y: 200, width: 80, height: 40 })] }),
      node({ children: [judgeInner({ x: 200, y: 200, width: 80, height: 40 })] }),
    ],
  });
  const skillIcon = node({
    name: 'skillIcon',
    texture: { textureCacheIds: ['active_skills/icon/10002.png'] },
    bounds: { x: 387.45, y: 548.93, width: 72, height: 72 },
  });
  const skillbase = node({ children: [node({ children: [node(), node(), skillIcon] })] });
  const skillLayer = node({
    visible: layerVisible,
    children: [node(), node(), node(), node(), node(), skillbase],
  });
  const layer = node({
    children: [node(), node(), node(), node(), judgeList,
      node(), node(), node(), skillLayer],
  });
  return node({ children: [node({ children: [layer] })] });
}

// buildTree と同じ構造で、手札のスキルアイコンだけを差し替えたツリー
function buildTreeCards(iconFiles) {
  const bar = () => node({ bounds: { x: 10, y: 0, width: 50, height: 10 } });
  const judgeInner = (b) => node({ bounds: b, children: [node(), node(), bar()] });
  const judgeList = node({
    children: [
      node({ children: [judgeInner({ x: 0, y: 200, width: 80, height: 40 })] }),
      node({ children: [judgeInner({ x: 100, y: 200, width: 80, height: 40 })] }),
      node({ children: [judgeInner({ x: 200, y: 200, width: 80, height: 40 })] }),
    ],
  });
  const cards = iconFiles.map((f, i) => node({
    children: [node(), node(), node({
      name: 'skillIcon',
      texture: { textureCacheIds: [f] },
      bounds: { x: 387.45 + i * 100, y: 548.93, width: 72, height: 72 },
    })],
  }));
  const skillbase = node({ children: cards });
  const skillLayer = node({
    visible: true,
    children: [node(), node(), node(), node(), node(), skillbase],
  });
  const layer = node({
    children: [node(), node(), node(), node(), judgeList,
      node(), node(), node(), skillLayer],
  });
  return node({ children: [node({ children: [layer] })] });
}

const taps = [];
const runCalls = [];
let rafCb = null;
const realSetTimeout = setTimeout;
class El {
  constructor() { this.style = {}; this.children = []; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}
const sandbox = {
  __scProbe: {
    getConsole: () => ({ log: () => {} }),
    snapshot: () => ({ images: [], coordinate: { logical: { width: 1136, height: 640 } } }),
    snapshotWithTree: () => ({ images: [] }),
    tap: (pt) => { taps.push(pt); return Promise.resolve({ changed: true }); },
    run: (flow) => { runCalls.push(flow); return Promise.resolve({ status: 'done' }); },
  },
  document: { body: new El(), createElement: () => new El(), addEventListener() {} },
  requestAnimationFrame: (cb) => { rafCb = cb; },
  setTimeout: (fn) => realSetTimeout(fn, 0),
  clearInterval: () => {}, setInterval: () => 1,
  Date, console,
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const util = sandbox.window.__battleUtil;
assert.ok(util, '__battleUtil がある');
assert.equal(typeof util.mskill, 'function', 'mskill が追加されている');

const flush = async () => { await new Promise((r) => realSetTimeout(r, 1)); };
async function drive(promise) {
  let settled = false;
  promise.then(() => { settled = true; }, () => { settled = true; });
  for (let i = 0; i < 200 && !settled; i++) {
    if (rafCb) { const cb = rafCb; rafCb = null; cb(); }
    await flush();
  }
  assert.ok(settled, 'run1turn が完了する');
}
const ICONS = [{ file: 'active_skills/icon/10002.png' }];

// A. 非表示ゲート
await drive(util.run1turn({ images: ICONS, tree: buildTree(false) }));
assert.equal(taps.length, 0, 'A: 非表示ならタップしない');
assert.ok(util.lastfail > 0, 'A: lastfail が立つ');
console.log('ok A: 非表示ゲート');

// B. クールダウン (lastfail から 1 秒以内は条件が揃っても動かない)
await drive(util.run1turn({ images: ICONS, tree: buildTree(true) }));
assert.equal(taps.length, 0, 'B: クールダウン中はタップしない');
console.log('ok B: クールダウン');

// C. skill 経路
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({ images: ICONS, tree: buildTree(true) }));
assert.deepEqual(taps[0], { x: 423.45, y: 584.93 }, 'C: スキルアイコンの中心をタップ');
assert.deepEqual(taps[1], { x: 140, y: 220 }, 'C: judge[mode=2] の中心をタップ');
assert.equal(util.run1turn.locked, false, 'C: ロックが解放される');
console.log('ok C: skill 経路');

// D. mskill 経路
sandbox.__scBattle.config.memory = 'now'; // 即撃ち設定で従来経路を検証する
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
const heartSnap = {
  images: [...ICONS, { file: 'icon_heart_100.png' }],
  tree: buildTree(true),
};
await drive(util.run1turn(heartSnap));
assert.ok(runCalls.some((f) => f[0] && f[0].tapImage === 'icon_heart_100.png'),
  'D: ハートを tapImage で使う');
assert.ok(taps.some((p) => p.x === 140 && p.y === 220), 'D: judge[mode] をタップ');
assert.ok(taps.some((p) => p.x === 100 && p.y === 100), 'D: 最後に閉じタップ');
console.log('ok D: mskill 経路');

// E. 思い出 'la': 全員在席の序盤は温存して通常スキルを撃つ
sandbox.__scBattle.config.memory = 'la';
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn(heartSnap));
assert.ok(!runCalls.some((f) => f[0] && f[0].tapImage === 'icon_heart_100.png'),
  'E: 温存中はハートを使わない');
assert.deepEqual(taps[0], { x: 423.45, y: 584.93 }, 'E: 通常スキルのアイコンをタップ');
assert.deepEqual(taps[1], { x: 140, y: 220 }, 'E: judge[mode] をタップ');
console.log('ok E: 思い出は温存 (la)');

// F. 思い出 'la': 審査員が1人退場した終盤は撃つ
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
const leftTree = buildTree(true);
leftTree.children[0].children[0].children[4].children[2].children[0].children[2].bounds.x = 0;
await drive(util.run1turn({ images: heartSnap.images, tree: leftTree }));
assert.ok(runCalls.some((f) => f[0] && f[0].tapImage === 'icon_heart_100.png'),
  'F: 退場が出たら思い出を撃つ');
assert.ok(taps.some((p) => p.x === 100 && p.y === 100), 'F: 最後に閉じタップ');
console.log('ok F: 思い出は終盤に発動 (la)');

// G. trend + plan auto: 特化 (Da) が流3位なら流1 (Vi = judge3) を狙う
sandbox.__scBattle.config.trend = ['vi', 'vo', 'da'];
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({ images: ICONS, tree: buildTree(true) }));
assert.deepEqual(taps[1], { x: 240, y: 220 }, 'G: 流1審査員 (judge3) をタップ');
console.log('ok G: trend プラン (auto)');

// H. plan='spec' なら trend があっても従来どおり judge[mode]
sandbox.__scBattle.config.plan = 'spec';
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({ images: ICONS, tree: buildTree(true) }));
assert.deepEqual(taps[1], { x: 140, y: 220 }, 'H: judge[mode] をタップ');
console.log('ok H: plan spec は従来動作');

// I. 予測アピール: Da 特化 (500) なら、流1=Vi 審査員にも Da 札が Vi 札 (Excellent) に勝つ
sandbox.__scBattle.config.plan = 'auto';
sandbox.__scBattle.config.stats = { vo: 100, da: 500, vi: 100 };
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: [{ file: 'active_skills/icon/10002.png' }, { file: 'active_skills/icon/10003.png' }],
  tree: buildTreeCards(['active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.deepEqual(taps[0], { x: 423.45, y: 584.93 }, 'I: Da 札 (予測 1000) をタップ');
assert.deepEqual(taps[1], { x: 240, y: 220 }, 'I: 流1審査員 (judge3) をタップ');
console.log('ok I: 予測アピール (特化札が不一致で勝つ)');

// J. 予測アピール: ステが平たければ同属性札 (Excellent) が勝つ
sandbox.__scBattle.config.stats = { vo: 100, da: 150, vi: 100 };
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: [{ file: 'active_skills/icon/10002.png' }, { file: 'active_skills/icon/10003.png' }],
  tree: buildTreeCards(['active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.deepEqual(taps[0], { x: 523.45, y: 584.93 }, 'J: Vi 札 (予測 400) をタップ');
assert.deepEqual(taps[1], { x: 240, y: 220 }, 'J: 流1審査員 (judge3) をタップ');
console.log('ok J: 予測アピール (同属性札が勝つ)');

// K. stats が無ければ特化札優先 (従来動作)。手札の並びが Vi→Da でも Da 札を選ぶ
sandbox.__scBattle.config.stats = null;
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: [{ file: 'active_skills/icon/10003.png' }, { file: 'active_skills/icon/10002.png' }],
  tree: buildTreeCards(['active_skills/icon/10003.png', 'active_skills/icon/10002.png']),
}));
assert.deepEqual(taps[0], { x: 523.45, y: 584.93 }, 'K: Da 札 (特化) をタップ');
console.log('ok K: stats なしは特化札優先');

console.log('BATTLE GATES TESTS PASSED');
