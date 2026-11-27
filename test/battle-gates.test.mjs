// shinycolors-battle.user.js の run1turn ゲート検証 (2026-11-16 彼の更新分)
//   A. skillSelectLayer が非表示なら動かない (lastfail が立つ)
//   B. ゲート失敗直後 1 秒は、条件が揃っても動かない (クールダウン)
//   C. 条件が揃えば skill 経路でアイコン→judge[mode] をタップする
//   D. icon_heart_100 があれば mskill 経路 (tapImage→judge→roulette→閉じタップ)。memory='now' で検証
//   E. memory='la' (デフォルト) では増加幅でゲージ満杯になる審査員がいなければ温存し通常スキルを撃つ
//   F. memory='la' で増加幅が審査員のゲージを満杯にするなら、その審査員を LA で仕留める
//   W. memory='la' で満杯になるのが退場した審査員だけなら撃たない
//   AC. memory='la' で満杯になる審査員が複数なら、旧計算 (自属性 P ステ) 最大の審査員を狙う
//   AB. スキル選択: 増加幅でゲージ満杯にできる札があれば、旧計算最大の札でその審査員を仕留める
//   G. trend + plan='auto': 特化が流3位なら流1審査員を狙う
//   H. plan='spec' なら trend があっても従来どおり judge[mode]
//   I. 予測アピール: 特化ステが高いと特化札が不一致でも同属性札に勝つ
//   J. 予測アピール: ステが平たいと同属性札 (Excellent) が勝つ
//   K. stats が無ければ特化札優先 (従来動作) にフォールバック
//   L. gamemode=1 (fes): skillLayer (/0/0/9) が非表示なら動かない
//   M. gamemode=1 (fes): 手札 (/0/0/9/7) → judge (/0/0/5/{i}/0) をタップする。
//      構造は実機 fixtures (fes-concert.json / fes-concert2.json) に合わせた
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
    // 既定では「スキル選択後の UI が出ている」状態を返す (skill の確認用)
    snapshot: () => ({ images: [{ file: 'skill_detail_base.png' }], coordinate: { logical: { width: 1136, height: 640 } } }),
    snapshotWithTree: () => ({ images: [{ file: 'skill_detail_base.png' }] }),
    tap: (pt) => { taps.push(pt); return Promise.resolve({ changed: true }); },
    run: (flow) => { runCalls.push(flow); return Promise.resolve({ status: 'done' }); },
  },
  document: { body: new El(), createElement: () => new El(), addEventListener() {} },
  requestAnimationFrame: (cb) => { rafCb = cb; },
  // poll スリープ (pollMs=60000 に設定) だけは発火させず、while ループを
  // テスト中眠らせる。それ以外の sleep は従来どおり即時解放する
  setTimeout: (fn, ms) => (ms >= 60000 ? 0 : realSetTimeout(fn, 0)),
  clearInterval: () => {}, setInterval: () => 1,
  Date, console,
};
// HLUI の偽物: writeUi / pushUi の意味論だけ再現し、内容を保持する
const hluiTabs = {};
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
sandbox.__scHLUI = { Tab: (name) => (hluiTabs[name] = new FakeTab(name)) };
sandbox.window = sandbox;
sandbox.unsafeWindow = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const util = sandbox.window.__battleUtil;
// 既存シナリオは従来経路 (同倍率仮定・開始時読み取りなし) を検証する
sandbox.__scBattle.config.cardDetail = false;
sandbox.__scBattle.config.judgeDetail = false;
sandbox.__scBattle.config.pollMs = 60000; // ループは眠らせ、tick は直接叩いて検証する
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

// 増加幅プレビュー付きスナップショット (Z の gaugeTreeZ と同じ構造)。
// inc[j] = 審査員 j の増加幅 (現在値 10 固定なので preview = 10 + inc)
const gaugeLayerT = (alpha, w) => ({
  texture: { textureCacheIds: ['interesting_gauge.png'] },
  alpha: alpha, children: [{ bounds: { x: 0, y: 0, width: w, height: 16 } }],
});
const gaugeSnapOf = (inc) => {
  const judgeNode = (j) => {
    const cur = 10;
    const container = { children: [gaugeLayerT(0.49, cur + inc[j]), gaugeLayerT(1, cur)] };
    return { children: [{ children: [{}, {}, container] }] };
  };
  return {
    images: [{ file: 'skill_detail_base.png' }],
    tree: { children: [{ children: [{ children: [{}, {}, {}, {}, { children: [judgeNode(0), judgeNode(1), judgeNode(2)] }] }] }] },
    coordinate: { logical: { width: 1136, height: 640 } },
  };
};
const keepTreeE = sandbox.__scProbe.snapshotWithTree;

// E. 思い出 'la': ハートを選択して増加幅を見るが、ゲージ満杯になる
//    審査員がいなければ温存して通常スキルを撃つ
sandbox.__scBattle.config.memory = 'la';
util.judgeInfo = null;
sandbox.__scProbe.snapshotWithTree = () => gaugeSnapOf([5, 5, 5]);
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn(heartSnap));
assert.ok(runCalls.some((f) => f[0] && f[0].tapImage === 'icon_heart_100.png'),
  'E: 増加幅確認のためハートは選択する');
assert.deepEqual(taps[0], { x: 423.45, y: 584.93 }, 'E: 温存して通常スキルのアイコンをタップ');
assert.deepEqual(taps[1], { x: 140, y: 220 }, 'E: judge[mode] をタップ');
assert.ok(!taps.some((p) => p.x === 100 && p.y === 100), 'E: 思い出は撃たない (閉じタップなし)');
console.log('ok E: 思い出は温存 (la)');

// F. 思い出 'la': 増加幅で judge3 のゲージが満杯になるなら、その審査員を
//    LA で仕留める (狙いはプラン対象ではなく満杯になる審査員)
sandbox.__scProbe.snapshotWithTree = () => gaugeSnapOf([5, 5, 90]);
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn(heartSnap));
assert.ok(runCalls.some((f) => f[0] && f[0].tapImage === 'icon_heart_100.png'),
  'F: 満杯になる審査員がいれば思い出を撃つ');
assert.ok(taps.some((p) => p.x === 240 && p.y === 220), 'F: 満杯になる judge3 をタップ (LA 狙い)');
assert.ok(taps.some((p) => p.x === 100 && p.y === 100), 'F: 最後に閉じタップ');
assert.ok(!taps.some((p) => p.x === 423.45 && p.y === 584.93), 'F: 通常スキルは撃たない');
console.log('ok F: 思い出は LA 用に発動 (la)');

// AC. 思い出 'la': 満杯になる審査員が複数 (judge2 と judge3) なら、
//     旧計算最大 (自属性 P ステが大きい方 = Vi 200 > Da 50) の judge3 を狙う
sandbox.__scProbe.snapshotWithTree = () => gaugeSnapOf([5, 90, 90]);
sandbox.__scBattle.config.stats = { vo: 100, da: 50, vi: 200 };
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn(heartSnap));
assert.ok(taps.some((p) => p.x === 240 && p.y === 220), 'AC: 自属性ステ最大の judge3 をタップ');
assert.ok(!taps.some((p) => p.x === 140 && p.y === 220), 'AC: judge2 は狙わない');
sandbox.__scBattle.config.stats = null;
console.log('ok AC: 思い出 LA の審査員選択 (旧計算最大)');

// AL. 思い出 'la': 満杯になる審査員が複数 (judge2 と judge3) で流行が
//     読めているときは、旧計算最大 (judge3) でなく流行順位が高い方
//     (trend 1位の Da = judge2) を狙う
sandbox.__scProbe.snapshotWithTree = () => gaugeSnapOf([5, 90, 90]);
sandbox.__scBattle.config.stats = { vo: 100, da: 50, vi: 200 };
sandbox.__scBattle.config.trend = ['da', 'vi', 'vo'];
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn(heartSnap));
assert.ok(taps.some((p) => p.x === 140 && p.y === 220), 'AL: 流行 1位の judge2 をタップ');
assert.ok(!taps.some((p) => p.x === 240 && p.y === 220), 'AL: judge3 は狙わない');
sandbox.__scBattle.config.stats = null;
sandbox.__scBattle.config.trend = null;
console.log('ok AL: 思い出 LA は流行順位を優先');

// W. 思い出 'la': 増加幅で満杯になるのが退場した審査員 (judge3) だけなら
//    撃たずに温存し、通常スキルを撃つ
sandbox.__scProbe.snapshotWithTree = () => gaugeSnapOf([5, 5, 90]);
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
const leftTree = buildTree(true);
leftTree.children[0].children[0].children[4].children[2].children[0].children[2].bounds.x = 0;
await drive(util.run1turn({ images: heartSnap.images, tree: leftTree }));
assert.ok(runCalls.some((f) => f[0] && f[0].tapImage === 'icon_heart_100.png'),
  'W: 増加幅確認のためハートは選択する');
assert.deepEqual(taps[0], { x: 423.45, y: 584.93 }, 'W: 温存して通常スキルのアイコンをタップ');
assert.ok(!taps.some((p) => p.x === 100 && p.y === 100), 'W: 思い出は撃たない (閉じタップなし)');
sandbox.__scProbe.snapshotWithTree = keepTreeE;
console.log('ok W: 満杯が退場審査員のみなら温存 (la)');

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

// fes 構造のツリー (実機スナップショット準拠):
//   judgeList /0/0/5、審査員 /0/0/5/{i}/0 (ゲージコンテナはその子 {3})、
//   スキルレイヤー /0/0/9、手札 /0/0/9/7 (アイコンは各札の子 {3}、
//   思い出札と change ベースは skillIcon を持たない)
function buildTreeFes(layerVisible) {
  const bar = () => node({ bounds: { x: 18, y: 0, width: 50, height: 16 } });
  const judgeInner = (b) => node({
    bounds: b,
    children: [node(), node(), node(), bar()],
  });
  const judgeList = node({
    children: [
      node({ children: [judgeInner({ x: 0, y: 8.5, width: 125, height: 145 })] }),
      node({ children: [judgeInner({ x: 0, y: 156.5, width: 125, height: 145 })] }),
      node({ children: [judgeInner({ x: 1.5, y: 304.5, width: 124, height: 145 })] }),
    ],
  });
  const card = (icon, cx) => node({
    children: [node(), node(), node(), node({
      name: 'skillIcon',
      texture: { textureCacheIds: [icon] },
      bounds: { x: cx - 36, y: 555.93, width: 72, height: 72 },
    })],
  });
  const skillbase = node({
    children: [
      node({ children: [] }), // 札選択中に出る change ベース (skillIcon なし)
      card('active_skills/icon/10001.png', 423.5),
      card('active_skills/icon/10002.png', 627.5),
      card('active_skills/icon/10002.png', 831.5),
      node({ children: [node(), node(), node(), node()] }), // 思い出札 (skillIcon なし)
    ],
  });
  const skillLayer = node({
    visible: layerVisible,
    children: [node(), node(), node(), node(), node(), node(), node(), skillbase],
  });
  const layer = node({
    children: [node(), node(), node(), node(), node(), judgeList,
      node(), node(), node(), skillLayer],
  });
  return node({ children: [node({ children: [layer] })] });
}

// L. fes: skillLayer 非表示ゲート
sandbox.__scBattle.config.gamemode = 1;
sandbox.__scBattle.config.trend = null;
sandbox.__scBattle.config.plan = 'auto';
taps.length = 0; runCalls.length = 0;
await drive(util.run1turn({ images: ICONS, tree: buildTreeFes(false) }));
assert.equal(taps.length, 0, 'L: fes でも非表示ならタップしない');
assert.ok(util.lastfail > 0, 'L: lastfail が立つ');
console.log('ok L: fes 非表示ゲート');

// M. fes: skill 経路 (手札 /0/0/9/7 → judge /0/0/5/1/0)
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({ images: ICONS, tree: buildTreeFes(true) }));
assert.deepEqual(taps[0], { x: 627.5, y: 591.93 }, 'M: fes 手札の Da 札 (特化) をタップ');
assert.deepEqual(taps[1], { x: 62.5, y: 229 }, 'M: fes judge[mode=2] をタップ');
console.log('ok M: fes skill 経路');

// 一時停止 > スキルタブのモック (実機 produce-battle-pause-skilltab.json 準拠)。
// ヘッダーに P 本人のメンタルと Vo/Da/Vi、見出しの下に所持スキルが並ぶ
function buildPauseSnap() {
  const R = '(render-hook root)/0/0/11';
  const img = (file, path, x, y, w = 40, h = 40) => ({
    file, path, center: { x, y },
    bounds: { x: x - w / 2, y: y - h / 2, width: w, height: h },
  });
  const txt = (text, path, x, y) => ({
    text, path, center: { x, y }, bounds: { x, y, width: 10, height: 10 },
  });
  const images = [], texts = [];
  images.push(img('icon_status_mental.png', R + '/3/0/0', 518, 79));
  texts.push(txt('153/153', R + '/3/0/3', 598, 82));
  images.push(img('icon_status_vocal.png', R + '/3/1/0', 686, 80));
  texts.push(txt('80', R + '/3/1/2', 769, 80));
  images.push(img('icon_status_dance.png', R + '/3/2/0', 806, 80));
  texts.push(txt('407', R + '/3/2/2', 883, 80));
  images.push(img('icon_status_visual.png', R + '/3/3/0', 924, 80));
  texts.push(txt('59', R + '/3/3/2', 1007, 80));
  // 思い出カード (見出しより上にあるので対象外になるはず)
  images.push(img('skill_card_base.png', R + '/4/0/1/0/0/0', 566, 181, 200, 100));
  const P_CARD = 'images/content/idols/concert_card/ba97d7c2b392de885ad3867914662e90_1040110060.png';
  texts.push(txt('プロデュースアイドル所持スキル', R + '/4/0/1/0/2/0/1', 280, 270));
  [10001, 10002, 10002, 10002].forEach((icon, i) => {
    const x = 231 + i * 220, p = R + '/4/0/1/0/2/1/' + i;
    images.push(img('skill_card_base.png', p + '/0', x, 329, 200, 100));
    images.push(img(P_CARD, p + '/1', x - 34, 329));
    images.push(img('active_skills/icon/' + icon + '.png', p + '/2', x + 54, 328));
  });
  texts.push(txt('サポートアイドル所持スキル', R + '/4/0/1/0/1/0/1', 262, 396));
  ['009', '027', '003', '024'].forEach((id, i) => {
    const x = 231 + i * 220, p = R + '/4/0/1/0/1/1/' + i;
    images.push(img('skill_card_base.png', p + '/0', x, 455, 200, 100));
    images.push(img('images/content/characters/concert_card/' + id + '.png', p + '/1', x - 34, 455));
    images.push(img('active_skills/icon/10002.png', p + '/2', x + 54, 454));
  });
  return {
    buttons: [
      { name: 'tabSkillOff', path: R + '/6/2', center: { x: 297, y: 72 }, texture: 'concert_pause_dialog_skill_tab_button_off.png@135,628,130x44' },
      { name: 'resumeButton', path: R + '/9', center: { x: 647, y: 552 } },
    ],
    texts, images,
    tree: buildTree(true),
    coordinate: { logical: { width: 1136, height: 640 } },
  };
}

// N. start (オーディション) で一時停止 > スキルタブからデッキを取得し、
//    stop でクリアする
sandbox.__scBattle.config.gamemode = 0;
sandbox.__scBattle.config.stats = null;
let paused = false;
const origTap = sandbox.__scProbe.tap;
const origSnapWithTree = sandbox.__scProbe.snapshotWithTree;
sandbox.__scProbe.tap = (pt) => {
  taps.push(pt);
  if (pt.x === 1098 && pt.y === 38) paused = true;
  if (pt.x === 647 && pt.y === 552) paused = false;
  return Promise.resolve({ changed: true });
};
sandbox.__scProbe.snapshotWithTree = () => (paused ? buildPauseSnap() : {
  buttons: [{ name: 'pauseButton', path: '(render-hook root)/0/0/2', center: { x: 1098, y: 38 } }],
  texts: [], images: ICONS, tree: buildTree(true),
  coordinate: { logical: { width: 1136, height: 640 } },
});
taps.length = 0;
sandbox.__scBattle.start();
for (let i = 0; i < 100 && !util.deckInfo; i++) await flush();
assert.ok(util.deckInfo, 'N: deckInfo が取得できる');
assert.deepEqual(util.deckInfo.stats, { vo: 80, da: 407, vi: 59 }, 'N: P 本人のステータス');
assert.deepEqual(util.deckInfo.mental, { cur: 153, max: 153 }, 'N: メンタル');
assert.equal(util.deckInfo.skills.length, 8, 'N: スキルは 8 枚 (思い出カードは除く)');
assert.deepEqual(
  util.deckInfo.skills.filter((s) => s.owner === 'produce').map((s) => s.attr),
  [1, 2, 2, 2], 'N: P 本人の札の属性');
assert.deepEqual(
  util.deckInfo.skills.filter((s) => s.owner === 'support').map((s) => s.card),
  ['009', '027', '003', '024'].map((id) => 'images/content/characters/concert_card/' + id + '.png'),
  'N: サポートの持ち主');
assert.deepEqual(sandbox.__scBattle.config.stats, { vo: 80, da: 407, vi: 59 },
  'N: stats 未設定ならヘッダー値で補完する');
assert.ok(taps.some((p) => p.x === 1098 && p.y === 38), 'N: pauseButton をタップ');
assert.ok(taps.some((p) => p.x === 647 && p.y === 552), 'N: resumeButton で閉じる');
sandbox.__scBattle.stop();
assert.equal(util.deckInfo, null, 'N: stop でクリアされる');
console.log('ok N: デッキ取得 (一時停止 > スキルタブ)');

// O. fes でもデッキ取得する (実機フィクスチャ fes-pause-deck.json)。
//    役割レイアウトで10枚読み、10018 の札は attr: null で保持する。
//    stats 未設定ならユニット合計で補完し、設定済みなら上書きしない。
sandbox.__scBattle.config.gamemode = 1;
sandbox.__scBattle.config.stats = null;
const fesDeckFixture = JSON.parse(fs.readFileSync(new URL('./fixtures/fes-pause-deck.json', import.meta.url), 'utf8'));
sandbox.__scProbe.snapshotWithTree = () => (paused ? fesDeckFixture : {
  buttons: [{ name: 'pauseButton', path: '(render-hook root)/0/0/2', center: { x: 1098, y: 38 } }],
  texts: [], images: ICONS, tree: buildTree(true),
  coordinate: { logical: { width: 1136, height: 640 } },
});
taps.length = 0;
sandbox.__scBattle.start();
for (let i = 0; i < 100 && !util.deckInfo; i++) await flush();
assert.ok(util.deckInfo, 'O: fes でも deckInfo が取得できる');
assert.equal(util.deckInfo.skills.length, 10, 'O: スキルは 10 枚 (思い出カードは除く)');
assert.deepEqual(util.deckInfo.skills.map((sk) => sk.owner),
  ['リーダー', 'リーダー', 'ボーカル担当', 'ボーカル担当', 'センター', 'センター',
   'ダンス担当', 'ダンス担当', 'ビジュアル担当', 'ビジュアル担当'],
  'O: owner は役割名で役割順');
assert.deepEqual(util.deckInfo.skills.map((sk) => sk.attr),
  [1, 1, 1, 1, 1, null, 2, 2, 3, 3],
  'O: 10018 の札は attr: null で残る');
assert.deepEqual(util.deckInfo.stats, { vo: 6785, da: 6524, vi: 7466 }, 'O: ユニット合計');
assert.deepEqual(util.deckInfo.mental, { cur: 4250, max: 4250 }, 'O: メンタル');
assert.equal(util.deckInfo.produceCard, null, 'O: fes では produceCard は null');
assert.deepEqual(sandbox.__scBattle.config.stats, { vo: 6785, da: 6524, vi: 7466 },
  'O: stats 未設定ならユニット合計で補完する');
sandbox.__scBattle.stop();
sandbox.__scBattle.config.stats = { vo: 1, da: 2, vi: 3 };
sandbox.__scBattle.start();
for (let i = 0; i < 100 && !util.deckInfo; i++) await flush();
assert.ok(util.deckInfo, 'O: 2回目も取得できる');
assert.deepEqual(sandbox.__scBattle.config.stats, { vo: 1, da: 2, vi: 3 },
  'O: stats 設定済みなら上書きしない');
sandbox.__scBattle.stop();
sandbox.__scBattle.config.stats = null;
sandbox.__scBattle.config.gamemode = 0;
sandbox.__scProbe.tap = origTap;
sandbox.__scProbe.snapshotWithTree = origSnapWithTree;
console.log('ok O: fes デッキ取得 (役割レイアウト + ユニット合計で stats 補完)');

// P. 札タップ後に選択 UI が出ない (タップ未処理) 場合は、審査員を叩かず
//    札を1回打ち直し、それでもダメなら見送る (lastfail が立つ)
sandbox.__scBattle.config.gamemode = 0;
sandbox.__scBattle.config.stats = null;
sandbox.__scBattle.config.trend = null;
const noSelSnap = () => ({ images: [], texts: [], buttons: [], coordinate: { logical: { width: 1136, height: 640 } } });
const keepSnap = sandbox.__scProbe.snapshot;
const keepSnapTree = sandbox.__scProbe.snapshotWithTree;
sandbox.__scProbe.snapshot = noSelSnap;
sandbox.__scProbe.snapshotWithTree = noSelSnap;
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({ images: ICONS, tree: buildTree(true) }));
assert.deepEqual(taps, [
  { x: 423.45, y: 584.93 }, { x: 423.45, y: 584.93 },
], 'P: 札を2回叩き、審査員は叩かない');
assert.ok(Date.now() - util.lastfail < 5000, 'P: 見送りで lastfail が立つ');
console.log('ok P: 選択 UI が出なければ審査員を叩かない');

// Q. 審査員詳細 (興味値) ダイアログが出ていたら、打ち直しの前に閉じる
sandbox.__scProbe.snapshotWithTree = () => ({
  images: [], coordinate: { logical: { width: 1136, height: 640 } },
  texts: [{ text: '興味値', path: '(render-hook root)/0/0/11/1/1/1/5', center: { x: 435, y: 117 } }],
  buttons: [{ name: null, path: '(render-hook root)/0/0/11/1/2/0', center: { x: 568, y: 564 }, texture: 'close_button.png@1,334,148x70' }],
});
sandbox.__scProbe.snapshot = sandbox.__scProbe.snapshotWithTree;
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({ images: ICONS, tree: buildTree(true) }));
assert.ok(taps.some((p) => p.x === 568 && p.y === 564), 'Q: close_button で審査員詳細を閉じる');
assert.ok(!taps.some((p) => p.x === 140 && p.y === 220), 'Q: 審査員は叩かない');
sandbox.__scProbe.snapshot = keepSnap;
sandbox.__scProbe.snapshotWithTree = keepSnapTree;
console.log('ok Q: 審査員詳細ダイアログを閉じてから打ち直す');

// R. 思い出アピールも同じ対策: ハートのタップ後に選択 UI が出なければ
//    審査員を叩かず、1回打ち直して見送る
sandbox.__scBattle.config.memory = 'now';
sandbox.__scProbe.snapshot = noSelSnap;
sandbox.__scProbe.snapshotWithTree = noSelSnap;
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn(heartSnap));
assert.equal(
  runCalls.filter((f) => f[0] && f[0].tapImage === 'icon_heart_100.png').length, 2,
  'R: ハートを2回叩く (打ち直し)');
assert.ok(!taps.some((p) => p.x === 140 && p.y === 220), 'R: 審査員は叩かない');
assert.ok(Date.now() - util.lastfail < 5000, 'R: 見送りで lastfail が立つ');
sandbox.__scProbe.snapshot = keepSnap;
sandbox.__scProbe.snapshotWithTree = keepSnapTree;
console.log('ok R: 思い出アピールも選択 UI を確認する');

// S. 札詳細読み: 各札をタップして実倍率・基礎能力を読み、予測アピールで選ぶ。
//    詳細では Vo 札 (100×3.0倍=300) が一致 Da 札 (100×1倍×2=200) に勝つ
//    (同倍率仮定の従来経路では Da が選ばれる条件で検証する)
sandbox.__scBattle.config.cardDetail = true;
sandbox.__scBattle.config.stats = { vo: 100, da: 100, vi: 100 };
sandbox.__scBattle.config.trend = null;
util.mode = 2;
const cardDetails = [
  { name: 'ボーカルアピール', effect: 'Vocal3倍アピール', status: '100' },
  { name: 'ダンスアピールI', effect: 'Dance1倍アピール', status: '100' },
  { name: 'ビジュアルアピール', effect: 'Visual1倍アピール', status: '100' },
];
const detailSnap = () => {
  const last = taps[taps.length - 1];
  const idx = Math.round((last.x - 423.45) / 100);
  const d = cardDetails[idx];
  return {
    images: [{ file: 'skill_detail_base.png', path: '(render-hook root)/0/0/6/0/0/0/0', center: { x: 451, y: 210 }, bounds: { x: 305, y: 134, width: 292, height: 152 } }],
    texts: [
      { text: d.name, path: '(render-hook root)/0/0/6/0/0/2', center: { x: 381, y: 215 } },
      { text: d.effect, path: '(render-hook root)/0/0/6/0/0/3', center: { x: 389, y: 238 } },
      { text: d.status, path: '(render-hook root)/0/0/6/0/0/4/1', center: { x: 469, y: 154 } },
    ],
    coordinate: { logical: { width: 1136, height: 640 } },
  };
};
sandbox.__scProbe.snapshotWithTree = detailSnap;
sandbox.__scProbe.snapshot = detailSnap;
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: ICONS,
  tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.deepEqual(taps, [
  { x: 423.45, y: 584.93 }, { x: 523.45, y: 584.93 }, { x: 623.45, y: 584.93 },
  { x: 423.45, y: 584.93 }, // 勝ち札 (Vo) の打ち直し
  { x: 140, y: 220 },       // 審査員 (Da)
], 'S: 詳細読みの予測で Vo 札を選び、審査員を叩く');
console.log('ok S: 札詳細読みで予測アピールが変わる');

// T. 詳細が読めない (矢印のみで詳細ベース無し) 場合は従来経路に落ちる
const arrowSnap = () => ({
  images: [{ file: 'judge_target_arrow.png', path: '(render-hook root)/0/0/4/0/1', center: { x: 160, y: 94 } }],
  texts: [], coordinate: { logical: { width: 1136, height: 640 } },
});
sandbox.__scProbe.snapshotWithTree = arrowSnap;
sandbox.__scProbe.snapshot = arrowSnap;
sandbox.__scBattle.config.stats = { vo: 100, da: 500, vi: 100 };
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: ICONS,
  tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.deepEqual(taps, [
  { x: 423.45, y: 584.93 }, // 詳細読みを試みる
  { x: 423.45, y: 584.93 }, // 詳細が出ないので同じ札を打ち直し、それでも読めず失敗
  { x: 523.45, y: 584.93 }, // 従来経路で Da 札
  { x: 140, y: 220 },
], 'T: 詳細が読めなければ従来経路');
sandbox.__scBattle.config.cardDetail = false;
sandbox.__scProbe.snapshot = keepSnap;
sandbox.__scProbe.snapshotWithTree = keepSnapTree;
console.log('ok T: 詳細読み失敗時はフォールバック');

// FH. 札タップが効かず詳細が出ない場合、同じ札を打ち直してから読む。
//     1 回目は矢印のみ (詳細ベース無し)、2 回目で詳細が出るケース
sandbox.__scBattle.config.cardDetail = true;
sandbox.__scBattle.config.stats = { vo: 100, da: 100, vi: 100 };
sandbox.__scBattle.config.trend = null;
let seenTapsFH = 0;
let card1TapsFH = 0;
const lateDetailSnap = () => {
  while (seenTapsFH < taps.length) {
    const t = taps[seenTapsFH++];
    if (t.x === 423.45 && t.y === 584.93) card1TapsFH++;
  }
  return card1TapsFH >= 2 ? detailSnap() : arrowSnap();
};
sandbox.__scProbe.snapshotWithTree = lateDetailSnap;
sandbox.__scProbe.snapshot = lateDetailSnap;
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: ICONS,
  tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.deepEqual(taps, [
  { x: 423.45, y: 584.93 }, // 1 回目: 詳細が出ない
  { x: 423.45, y: 584.93 }, // 打ち直しで詳細が出て読める
  { x: 523.45, y: 584.93 }, { x: 623.45, y: 584.93 },
  { x: 423.45, y: 584.93 }, // 勝ち札 (Vo) の打ち直し
  { x: 140, y: 220 },
], 'FH: 詳細が出なければ札を打ち直して読む');
sandbox.__scBattle.config.cardDetail = false;
sandbox.__scProbe.snapshot = keepSnap;
sandbox.__scProbe.snapshotWithTree = keepSnapTree;
console.log('ok FH: 詳細が出なければ札を打ち直す');

// U. 審査員詳細: 在席中の審査員をタップして興味値の実数 (現在/最大) を読む
sandbox.__scBattle.config.gamemode = 0;
const judgeCenters = [{ x: 40, y: 220 }, { x: 140, y: 220 }, { x: 240, y: 220 }];
const dlgIndex = () => {
  for (let i = taps.length - 1; i >= 0; i--) {
    const t = taps[i];
    if (t.x === 568 && t.y === 564) return -1;
    const ji = judgeCenters.findIndex((c) => c.x === t.x && c.y === t.y);
    if (ji >= 0) return ji;
  }
  return -1;
};
const busySeen = [];
const dlgSnap = () => {
  busySeen.push(sandbox.__scBattle.status().judgeBusy);
  const di = dlgIndex();
  const s = { tree: buildTree(true), images: [], texts: [], buttons: [], coordinate: { logical: { width: 1136, height: 640 } } };
  if (di >= 0) {
    s.texts = [
      // 実機ではダイアログより前にライバル体力「300/300」等が並ぶ (誤読対策の検証)
      { text: '300/300', path: '(render-hook root)/0/0/5/0/0/0/5/3', center: { x: 100, y: 100 } },
      { text: '153/153', path: '(render-hook root)/0/0/5/0/4/0/5/3', center: { x: 100, y: 400 } },
      { text: ['Vocal審査員', 'Dance審査員', 'Visual審査員'][di], path: '(render-hook root)/0/0/11/1/0/9', center: { x: 568, y: 60 } },
      { text: '興味値', path: '(render-hook root)/0/0/11/1/1/1/5', center: { x: 435, y: 117 } },
      { text: '0 / 40,000', path: '(render-hook root)/0/0/11/1/1/1/6', center: { x: 550, y: 117 } },
    ];
    s.buttons = [{ name: null, path: '(render-hook root)/0/0/11/1/2/0', center: { x: 568, y: 564 }, texture: 'close_button.png@1,334,148x70' }];
  }
  return s;
};
sandbox.__scProbe.snapshotWithTree = dlgSnap;
sandbox.__scProbe.snapshot = dlgSnap;
sandbox.__scBattle.start(); // S.running を立てる (judgeDetail=false なので自動取得は走らない)
await flush(); await flush();
taps.length = 0; runCalls.length = 0;
const infos = await util.readJudgeInterests();
assert.deepEqual(infos, [
  { cur: 0, max: 40000, attr: 1 },
  { cur: 0, max: 40000, attr: 2 },
  { cur: 0, max: 40000, attr: 3 },
], 'U: 3審査員の実数が読める');
assert.deepEqual(taps, [
  { x: 40, y: 220 }, { x: 568, y: 564 },
  { x: 140, y: 220 }, { x: 568, y: 564 },
  { x: 240, y: 220 }, { x: 568, y: 564 },
], 'U: 審査員タップ→閉じる、を3人分');
assert.deepEqual(sandbox.__scBattle.status().judges, infos, 'U: status に judges が出る');
assert.ok(busySeen.some((b) => b === true), 'U: 取得中は status().judgeBusy が立つ (sc-auto が閉じないためのフラグ)');
assert.equal(sandbox.__scBattle.status().judgeBusy, false, 'U: 取得後は judgeBusy が下りる');
// 実数で満タン判定: judgeInfo で cur>=max の審査員は在席扱いしない
util.state.judge[1].interesting = 50; util.state.judge[2].interesting = 50; util.state.judge[3].interesting = 50;
util.judgeInfo = [{ cur: 40000, max: 40000, attr: 1 }, { cur: 0, max: 40000, attr: 2 }, null];
util.mode = 1;
assert.equal(util.pickJudge(), 2, 'U: 満タンの審査員1を避けて2を選ぶ');
util.judgeInfo = null;
sandbox.__scBattle.stop('test');
sandbox.__scProbe.snapshot = keepSnap;
sandbox.__scProbe.snapshotWithTree = keepSnapTree;
console.log('ok U: 審査員詳細の実数読み取り');

// V. parseJudgeDetail は実機 fixture で「300/300」(ライバル体力) を誤読せず
//    興味値「0 / 40,000」を読む (過去に誤読で全審査員が退場扱いになった)
{
  const loadFixture = (name) =>
    JSON.parse(fs.readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
  assert.deepEqual(util.parseJudgeDetail(loadFixture('produce-battle-judge-vocal.json')),
    { cur: 0, max: 40000, attr: 1 }, 'V: Vocal');
  assert.deepEqual(util.parseJudgeDetail(loadFixture('produce-battle-judge-dance.json')),
    { cur: 0, max: 40000, attr: 2 }, 'V: Dance');
  assert.deepEqual(util.parseJudgeDetail(loadFixture('produce-battle-judge-visual.json')),
    { cur: 0, max: 40000, attr: 3 }, 'V: Visual');
  console.log('ok V: 審査員詳細パース (実機 fixture)');
}

// Y. trendFromSnap: 各審査員のサブツリーにある trend_order_N から流行順を読む。
//    trend_order の相対位置はモードで違う (オーディション .../5/0、フェス .../9/0)
//    ため、judge_image のパスから決めた審査員ルートのプレフィックスで対応付ける
{
  const loadFixture = (name) =>
    JSON.parse(fs.readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
  // 実機 fixture (フェス): Vo=2位 / Da=1位 / Vi=3位
  assert.deepEqual(util.trendFromSnap(loadFixture('fes-concert.json')),
    ['da', 'vo', 'vi'], 'Y: fes');
  // 実機 fixture (オーディション、pause ダイアログ表示中でも読める)
  assert.deepEqual(util.trendFromSnap(loadFixture('produce-battle-pause-skilltab.json')),
    ['da', 'vo', 'vi'], 'Y: audition');
  // 実機 fixture (オーディション、Vo=3位 / Da=1位 / Vi=2位)
  assert.deepEqual(util.trendFromSnap(loadFixture('produce-battle-trend.json')),
    ['da', 'vi', 'vo'], 'Y: audition 別順序');
  // 欠けていれば null
  const partial = loadFixture('fes-concert.json');
  partial.images = partial.images.filter((e) => e.file !== 'trend_order_2.png');
  assert.equal(util.trendFromSnap(partial), null, 'Y: 欠けは null');
  assert.equal(util.trendFromSnap({ images: [] }), null, 'Y: 空は null');
  // readTrend: 成功で config.trend に反映、失敗では既存値を残す
  sandbox.__scBattle.config.trend = null;
  assert.deepEqual(util.readTrend(loadFixture('fes-concert.json')),
    ['da', 'vo', 'vi'], 'Y: readTrend 戻り値');
  assert.deepEqual(sandbox.__scBattle.config.trend, ['da', 'vo', 'vi'],
    'Y: config.trend に反映');
  assert.equal(util.readTrend({ images: [] }), null, 'Y: readTrend 失敗は null');
  assert.deepEqual(sandbox.__scBattle.config.trend, ['da', 'vo', 'vi'],
    'Y: 失敗時は既存値を残す');
  sandbox.__scBattle.config.trend = null;
  console.log('ok Y: 流行順を snap から取得');
}

// Z. ゲージ増加幅: gaugePreviews がマスク幅から現在/プレビュー/増加幅を読み、
//    skill() は計算式ではなく対象審査員の増加幅で札を選ぶ
{
  const loadFixture = (name) =>
    JSON.parse(fs.readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
  // 実機 fixture (スキル選択中): Vo 43.21→52.25 / Da 9.53→17.09 / Vi 32.11→39.29
  assert.deepEqual(util.gaugePreviews(loadFixture('produce-battle-selection.json')), [
    { cur: 43.21, preview: 52.25, increase: 9.04 },
    { cur: 9.53, preview: 17.09, increase: 7.56 },
    { cur: 32.11, preview: 39.29, increase: 7.18 },
  ], 'Z: 実機 fixture の増加幅');
  assert.equal(util.gaugePreviews(loadFixture('produce-battle-trend.json')), null,
    'Z: ツリーの無い snap は null');
  assert.equal(util.gaugePreviews({ tree: null }), null, 'Z: 空は null');
  console.log('ok Z1: gaugePreviews (実機 fixture)');
}
sandbox.__scBattle.config.cardDetail = true;
sandbox.__scBattle.config.stats = { vo: 100, da: 100, vi: 100 };
sandbox.__scBattle.config.trend = null;
util.mode = 2; // 対象は Da 審査員
const cardDetailsZ = [
  { name: 'ボーカルアピール', effect: 'Vocal3倍アピール', status: '100' },
  { name: 'ダンスアピールI', effect: 'Dance1倍アピール', status: '100' },
  { name: 'ビジュアルアピール', effect: 'Visual1倍アピール', status: '100' },
];
// 増加幅 [Vo審査員, Da審査員, Vi審査員]: 計算式では Vo 札 (100×3=300) が勝つが、
// 対象 Da への増加幅は Da 札 (12) が最大。Vo 札は Vo 審査員への増加幅が
// 大きくても対象でなければ選ばれないことも併せて検証する
const previewIncZ = [
  { 0: 30, 1: 5, 2: 4 },
  { 0: 6, 1: 12, 2: 5 },
  { 0: 4, 1: 3, 2: 9 },
];
const gaugeLayerZ = (alpha, w) => ({
  texture: { textureCacheIds: ['interesting_gauge.png'] },
  alpha: alpha, children: [{ bounds: { x: 0, y: 0, width: w, height: 16 } }],
});
const gaugeTreeZ = (inc) => {
  const judgeNode = (j) => {
    const cur = 10;
    const container = { children: [gaugeLayerZ(0.49, cur + inc[j]), gaugeLayerZ(1, cur)] };
    return { children: [{ children: [{}, {}, container] }] };
  };
  return { children: [{ children: [{ children: [{}, {}, {}, {}, { children: [judgeNode(0), judgeNode(1), judgeNode(2)] }] }] }] };
};
const detailSnapZ = () => {
  const last = taps[taps.length - 1];
  const idx = Math.round((last.x - 423.45) / 100);
  const d = cardDetailsZ[idx];
  return {
    images: [{ file: 'skill_detail_base.png', path: '(render-hook root)/0/0/6/0/0/0/0', center: { x: 451, y: 210 }, bounds: { x: 305, y: 134, width: 292, height: 152 } }],
    texts: [
      { text: d.name, path: '(render-hook root)/0/0/6/0/0/2', center: { x: 381, y: 215 } },
      { text: d.effect, path: '(render-hook root)/0/0/6/0/0/3', center: { x: 389, y: 238 } },
      { text: d.status, path: '(render-hook root)/0/0/6/0/0/4/1', center: { x: 469, y: 154 } },
    ],
    tree: gaugeTreeZ(previewIncZ[idx]),
    coordinate: { logical: { width: 1136, height: 640 } },
  };
};
sandbox.__scProbe.snapshotWithTree = detailSnapZ;
sandbox.__scProbe.snapshot = detailSnapZ;
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: ICONS,
  tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.deepEqual(taps, [
  { x: 423.45, y: 584.93 }, { x: 523.45, y: 584.93 }, { x: 623.45, y: 584.93 },
  { x: 523.45, y: 584.93 }, // 勝ち札 (Da: 対象への増加幅 12) の打ち直し
  { x: 140, y: 220 },       // 審査員 (Da)
], 'Z: 増加幅で Da 札を選び、審査員を叩く');
assert.equal(util.cardReads[0].attr, 2, 'Z: cardReads 先頭は Da 札');
assert.equal(util.cardReads[0].score, 12, 'Z: score は対象審査員の増加幅');
assert.equal(util.cardReads[0].previews[1].increase, 12, 'Z: previews が記録される');
// Z3. 対象審査員への増加幅が全札で完全に一致 (HP カンスト) する場合は
//     増加幅ではなく前の計算式で選ぶ。Da 増加幅は全札 12 で一致するが、
//     計算式では Vo 札 (100×3倍=300) が勝つ (増加幅経路の同点処理では
//     特化札の Da が選ばれてしまう)
previewIncZ[0] = { 0: 30, 1: 12, 2: 4 };
previewIncZ[1] = { 0: 6, 1: 12, 2: 5 };
previewIncZ[2] = { 0: 4, 1: 12, 2: 9 };
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: ICONS,
  tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.deepEqual(taps, [
  { x: 423.45, y: 584.93 }, { x: 523.45, y: 584.93 }, { x: 623.45, y: 584.93 },
  { x: 423.45, y: 584.93 }, // 勝ち札 (Vo: 計算式 300) の打ち直し
  { x: 140, y: 220 },       // 審査員 (Da)
], 'Z3: 増加幅が全一致なら計算式で Vo 札を選ぶ');
assert.equal(util.cardReads[0].attr, 1, 'Z3: cardReads 先頭は Vo 札');
assert.equal(util.cardReads[0].score, 300, 'Z3: score は計算式の値');
console.log('ok Z3: 増加幅が全一致なら計算式に戻す');

// AB. スキル選択の LA 判定: Vo 札の増加幅が judge1 のゲージを満杯にする
//     (preview 10+90=100) なら、対象 (Da) の増加幅が最大の Da 札ではなく、
//     旧計算最大の Vo 札 (100×3倍×Excellent2=600) で judge1 を仕留める
previewIncZ[0] = { 0: 90, 1: 5, 2: 4 };
previewIncZ[1] = { 0: 6, 1: 12, 2: 5 };
previewIncZ[2] = { 0: 4, 1: 3, 2: 9 };
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: ICONS,
  tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.deepEqual(taps, [
  { x: 423.45, y: 584.93 }, { x: 523.45, y: 584.93 }, { x: 623.45, y: 584.93 },
  { x: 423.45, y: 584.93 }, // 勝ち札 (Vo) の打ち直し
  { x: 40, y: 220 },        // judge1 (LA 対象)
], 'AB: 満杯にできる Vo 札で judge1 を仕留める');
assert.equal(util.cardReads[0].attr, 1, 'AB: cardReads 先頭は Vo 札');
assert.equal(util.cardReads[0].score, 600, 'AB: score は旧計算 (対 judge1)');
console.log('ok AB: スキル選択の LA 判定');

// AK. スキル LA: 複数の審査員が同時に LA 可能 (Vo 札→judge2 が旧計算
//     300 で最大、Da 札→judge3 が 100) でも、流行順位が高い方
//     (trend 1位の Vi = judge3) を狙い、その審査員を仕留める札を打つ
previewIncZ[0] = { 0: 5, 1: 90, 2: 4 };
previewIncZ[1] = { 0: 6, 1: 5, 2: 90 };
previewIncZ[2] = { 0: 4, 1: 3, 2: 9 };
sandbox.__scBattle.config.trend = ['vi', 'da', 'vo'];
sandbox.__scProbe.snapshotWithTree = detailSnapZ;
sandbox.__scProbe.snapshot = detailSnapZ;
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: ICONS,
  tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.deepEqual(taps, [
  { x: 423.45, y: 584.93 }, { x: 523.45, y: 584.93 }, { x: 623.45, y: 584.93 },
  { x: 523.45, y: 584.93 }, // 勝ち札 (Da: judge3 を仕留める札) の打ち直し
  { x: 240, y: 220 },       // judge3 (流行 1位、LA 対象)
], 'AK: 流行 1位の judge3 を仕留める');
assert.equal(util.cardReads[0].attr, 2, 'AK: cardReads 先頭は Da 札');
assert.equal(util.cardReads[0].score, 100, 'AK: score は旧計算 (対 judge3)');
sandbox.__scBattle.config.trend = null;
console.log('ok AK: スキル LA は流行順位を優先');

// 統合 LA 判定用: ハート選択中 (札タップ前) は思い出の増加幅スナップを、
// 札タップ後はその札の詳細スナップを返す
let memInc = [5, 5, 5];
// 実機の詳細パネル切替を再現するトラッカー: ハートを tapImage したら
// 思い出パネル、札をタップしたら札詳細が表示される。selectMemory が
// 思い出詳細テキストを確認するようになったため、「直前のタップ位置」
// だけでは AO/FC の2回目の選択 (札詳細表示中のハート選択) を再現できない
const makePanelTracker = (cardY, xMin, xMax) => {
  let seenTaps = taps.length, seenRuns = runCalls.length, lastAction = null;
  return () => {
    if (taps.length < seenTaps) seenTaps = taps.length;
    if (runCalls.length < seenRuns) seenRuns = runCalls.length;
    if (taps.length > seenTaps) {
      seenTaps = taps.length;
      const pt = taps[taps.length - 1];
      if (pt && Math.abs(pt.y - cardY) < 1 && pt.x >= xMin && pt.x <= xMax) lastAction = 'card';
    }
    if (runCalls.length > seenRuns) {
      seenRuns = runCalls.length;
      const f = runCalls[runCalls.length - 1];
      if (f[0] && f[0].tapImage === 'icon_heart_100.png') lastAction = 'memory';
    }
    return lastAction;
  };
};
const trackUnion = makePanelTracker(584.93, 400, 650);
const snapUnion = () => {
  if (trackUnion() === 'memory') return gaugeSnapOf(memInc);
  const last = taps[taps.length - 1];
  const onCard = last && Math.abs(last.y - 584.93) < 1 && last.x >= 400 && last.x <= 650;
  return onCard ? detailSnapZ() : gaugeSnapOf(memInc);
};
sandbox.__scProbe.snapshotWithTree = snapUnion;
sandbox.__scProbe.snapshot = snapUnion;
sandbox.__scBattle.config.memory = 'la';
sandbox.__scBattle.config.trend = ['vi', 'da', 'vo'];
const heartCardsSnap = {
  images: [...ICONS, { file: 'icon_heart_100.png' }],
  tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
};

// AM. 統合 LA: 流行 1位の judge3 はスキル札でしか仕留められず、思い出で
//     仕留められるのは流行 2位の judge2 だけのとき、思い出は温存し、
//     judge3 を仕留める札 (Da) を打つ
previewIncZ[0] = { 0: 5, 1: 5, 2: 4 };
previewIncZ[1] = { 0: 5, 1: 5, 2: 90 };
previewIncZ[2] = { 0: 4, 1: 3, 2: 9 };
memInc = [5, 90, 5];
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn(heartCardsSnap));
assert.ok(runCalls.some((f) => f[0] && f[0].tapImage === 'icon_heart_100.png'),
  'AM: 思い出の増加幅は先に読む');
assert.deepEqual(taps, [
  { x: 423.45, y: 584.93 }, { x: 523.45, y: 584.93 }, { x: 623.45, y: 584.93 },
  { x: 523.45, y: 584.93 }, // 勝ち札 (Da) の打ち直し
  { x: 240, y: 220 },       // judge3 (流行 1位、LA 対象)
], 'AM: judge3 を仕留める Da 札を打つ');
assert.ok(!taps.some((p) => p.x === 100 && p.y === 100), 'AM: 思い出は撃たない');
console.log('ok AM: 統合 LA は流行 1位を札で仕留める (思い出は温存)');

// AN. 統合 LA: 流行 1位の judge3 を思い出でも仕留められるときは、
//     スキル札より思い出アピールを必ず使う (札詳細も読まない)
previewIncZ[0] = { 0: 5, 1: 5, 2: 4 };
previewIncZ[1] = { 0: 5, 1: 5, 2: 90 };
previewIncZ[2] = { 0: 4, 1: 3, 2: 9 };
memInc = [5, 5, 90];
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn(heartCardsSnap));
assert.ok(taps.some((p) => p.x === 240 && p.y === 220), 'AN: judge3 をタップ');
assert.ok(taps.some((p) => p.x === 100 && p.y === 100), 'AN: 思い出を撃つ (閉じタップ)');
assert.ok(!taps.some((p) => Math.abs(p.y - 584.93) < 1), 'AN: スキル札はタップしない');
console.log('ok AN: 統合 LA は思い出を優先 (流行 1位)');

// AO. 統合 LA: 流行 1位は誰も仕留められず、流行 2位の judge2 を思い出でも
//     札でも仕留められるときは、札詳細を読んだ上で思い出を優先する
previewIncZ[0] = { 0: 5, 1: 90, 2: 4 };
previewIncZ[1] = { 0: 6, 1: 5, 2: 5 };
previewIncZ[2] = { 0: 4, 1: 3, 2: 9 };
memInc = [5, 90, 5];
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn(heartCardsSnap));
assert.ok(taps.some((p) => Math.abs(p.y - 584.93) < 1), 'AO: 札詳細は読む');
assert.ok(taps.some((p) => p.x === 140 && p.y === 220), 'AO: judge2 をタップ');
assert.ok(taps.some((p) => p.x === 100 && p.y === 100), 'AO: 思い出を撃つ (閉じタップ)');
assert.ok(!taps.some((p) => p.x === 240 && p.y === 220), 'AO: judge3 は狙わない');
sandbox.__scBattle.config.trend = null;
console.log('ok AO: 統合 LA は思い出を優先 (流行 2位、札と競合)');
sandbox.__scBattle.config.cardDetail = false;
sandbox.__scProbe.snapshot = keepSnap;
sandbox.__scProbe.snapshotWithTree = keepSnapTree;
console.log('ok Z2: 増加幅で札を選ぶ');

// FA. フェス実機 fixture のパース: fesInfoFromSnap (ターン/思い出ゲージ/
//     スター倍率/ユニット一覧)、parseFesJudgeDetail (ボーナス類)、
//     parseJudgeDetail (興味値)、gaugePreviews (札選択中は増加幅が読める)
{
  const loadFixture = (name) =>
    JSON.parse(fs.readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
  sandbox.__scBattle.config.gamemode = 1;
  const fi = util.fesInfoFromSnap(loadFixture('fes-concert-t1.json'));
  assert.equal(fi.turn, 1, 'FA: 現在ターン');
  assert.equal(fi.turnLimit, 10, 'FA: ターン上限');
  assert.equal(fi.memoryPct, 30, 'FA: 思い出ゲージ (テンション黄=30%)');
  assert.deepEqual(fi.starMult, [1.5, 1, 2], 'FA: スター倍率 Vo1.5/Da1/Vi2');
  assert.equal(fi.units.length, 6, 'FA: ユニット6組');
  assert.equal(fi.myStars, 0, 'FA: 自ユニットのスター');
  assert.deepEqual(fi.myMental, { cur: 565, max: 565 }, 'FA: 自ユニットのメンタル');
  assert.deepEqual(util.parseFesJudgeDetail(loadFixture('fes-judge-detail.json')), {
    reaction: '一定間隔でメンタルに2倍ダメージ/Vocal10％DOWN[2ターン]',
    evalRule: 'この審査員にジャンル一致のアピールを行うと高評価',
    appealBonus: 'Vocal10％UP[3ターン]',
    satisfactionBonus: 'アピールエンハンス10％UP[10ターン]',
  }, 'FA: フェス審査員詳細');
  assert.deepEqual(util.parseJudgeDetail(loadFixture('fes-judge-detail.json')),
    { cur: 0, max: 9000, attr: 1 }, 'FA: フェスでも興味値が読める');
  assert.deepEqual(util.gaugePreviews(loadFixture('fes-card-selected.json')), [
    { cur: 0, preview: 13.53, increase: 13.53 },
    { cur: 0, preview: 6.77, increase: 6.77 },
    { cur: 0, preview: 6.77, increase: 6.77 },
  ], 'FA: フェス札選択中の増加幅');
  // 思い出選択中は増加幅が一切出ない (幅 0) — フェスの思い出が
  // 'la' の増加幅判定で撃てないことの実機根拠
  assert.deepEqual(util.gaugePreviews(loadFixture('fes-memory-selected.json')), [
    { cur: 0, preview: 0, increase: 0 },
    { cur: 0, preview: 0, increase: 0 },
    { cur: 0, preview: 0, increase: 0 },
  ], 'FA: フェス思い出選択中は増加幅ゼロ');
  sandbox.__scBattle.config.gamemode = 0;
  console.log('ok FA: フェス実機 fixture パース');
}

// フェス用スナップ工場: ゲージツリー (審査員 /0/0/5/{i}/0/3) と札詳細
const gaugeTreeFes = (inc, curs) => {
  const judgeNode = (j) => {
    const cur = curs ? curs[j] : 10;
    const container = { bounds: { x: 18, y: 0, width: 50, height: 16 },
      children: [gaugeLayerT(0.49, cur + inc[j]), gaugeLayerT(1, cur)] };
    return { children: [{ children: [{}, {}, {}, container] }] };
  };
  return { children: [{ children: [{ children: [{}, {}, {}, {}, {}, { children: [judgeNode(0), judgeNode(1), judgeNode(2)] }] }] }] };
};
const gaugeSnapOfFes = (inc) => ({
  images: [{ file: 'skill_detail_base.png' }],
  tree: gaugeTreeFes(inc),
  coordinate: { logical: { width: 1136, height: 640 } },
});
const fesDetailSnap = (details, incTable, cursTable) => () => {
  const last = taps[taps.length - 1];
  const idx = Math.round((last.x - 423.5) / 204);
  const d = details[idx];
  return {
    images: [{ file: 'skill_detail_base.png', path: '(render-hook root)/0/0/7/0/0/0/0', center: { x: 451, y: 210 }, bounds: { x: 305, y: 134, width: 292, height: 152 } }],
    texts: [
      { text: d.name, path: '(render-hook root)/0/0/7/0/0/2', center: { x: 381, y: 215 } },
      { text: d.effect, path: '(render-hook root)/0/0/7/0/0/3', center: { x: 389, y: 238 } },
      { text: d.status, path: '(render-hook root)/0/0/7/0/0/4/1', center: { x: 469, y: 154 } },
    ],
    tree: gaugeTreeFes(incTable[idx], cursTable && cursTable[idx]),
    coordinate: { logical: { width: 1136, height: 640 } },
  };
};
const buildTreeFesCards = (iconFiles) => {
  const bar = () => node({ bounds: { x: 18, y: 0, width: 50, height: 16 } });
  const judgeInner = (b) => node({ bounds: b, children: [node(), node(), node(), bar()] });
  const judgeList = node({
    children: [
      node({ children: [judgeInner({ x: 0, y: 8.5, width: 125, height: 145 })] }),
      node({ children: [judgeInner({ x: 0, y: 156.5, width: 125, height: 145 })] }),
      node({ children: [judgeInner({ x: 1.5, y: 304.5, width: 124, height: 145 })] }),
    ],
  });
  const cards = iconFiles.map((f, i) => node({
    children: [node(), node(), node(), node({
      name: 'skillIcon',
      texture: { textureCacheIds: [f] },
      bounds: { x: 387.5 + i * 204, y: 555.93, width: 72, height: 72 },
    })],
  }));
  cards.push(node({ children: [node(), node(), node(), node()] })); // 思い出札
  const skillbase = node({ children: cards });
  const skillLayer = node({
    visible: true,
    children: [node(), node(), node(), node(), node(), node(), node(), skillbase],
  });
  const layer = node({
    children: [node(), node(), node(), node(), node(), judgeList,
      node(), node(), node(), skillLayer],
  });
  return node({ children: [node({ children: [layer] })] });
};

// FB. fesMemoryTarget: 思い出 100% + ゲージ 50% 以上か残り 2 ターンで発動
sandbox.__scBattle.config.gamemode = 1;
util.state.judge[1].interesting = 30; util.state.judge[2].interesting = 55; util.state.judge[3].interesting = 10;
util.fesInfo = { turn: 3, turnLimit: 10, memoryPct: 100, starMult: [1, 1, 1], units: [], myStars: 0, myMental: null };
assert.equal(util.fesMemoryTarget(), 2, 'FB: ゲージ最大の審査員2');
util.state.judge[2].interesting = 40;
assert.equal(util.fesMemoryTarget(), null, 'FB: 全員 50% 未満で残りターンもあれば温存');
util.fesInfo = { turn: 9, turnLimit: 10, memoryPct: 100, starMult: [1, 1, 1], units: [], myStars: 0, myMental: null };
assert.equal(util.fesMemoryTarget(), 2, 'FB: 残り 2 ターンならゲージ最大を撃つ');
util.fesInfo = { turn: 9, turnLimit: 10, memoryPct: 90, starMult: [1, 1, 1], units: [], myStars: 0, myMental: null };
assert.equal(util.fesMemoryTarget(), null, 'FB: 思い出 100% 未満は撃たない');
sandbox.__scBattle.config.gamemode = 0;
assert.equal(util.fesMemoryTarget(), null, 'FB: オーディションでは常に null');
util.fesInfo = null;
console.log('ok FB: fesMemoryTarget');

// FC. フェス同時 LA: 思い出で judge1+judge2 を同時に満杯にでき、
//     judge3 (流行 1位) は札でしか満杯にできないときでも、オーディション
//     ルール (流行 1位を札で) より同時 LA (伝説の一瞬) を優先して思い出を撃つ
sandbox.__scBattle.config.gamemode = 1;
sandbox.__scBattle.config.memory = 'la';
sandbox.__scBattle.config.cardDetail = true;
sandbox.__scBattle.config.stats = { vo: 100, da: 100, vi: 100 };
sandbox.__scBattle.config.trend = ['vi', 'da', 'vo'];
util.mode = 2;
const previewIncF = [
  { 0: 5, 1: 5, 2: 4 },
  { 0: 5, 1: 5, 2: 90 },
  { 0: 4, 1: 3, 2: 9 },
];
let memIncF = [90, 90, 5];
const trackUnionFes = makePanelTracker(591.93, 400, 900);
const snapUnionFes = () => {
  if (trackUnionFes() === 'memory') return gaugeSnapOfFes(memIncF);
  const last = taps[taps.length - 1];
  const onCard = last && Math.abs(last.y - 591.93) < 1 && last.x >= 400 && last.x <= 900;
  return onCard ? fesDetailSnap(cardDetailsZ, previewIncF)() : gaugeSnapOfFes(memIncF);
};
sandbox.__scProbe.snapshotWithTree = snapUnionFes;
sandbox.__scProbe.snapshot = snapUnionFes;
const heartFesSnap = {
  images: [...ICONS, { file: 'icon_heart_100.png' }],
  tree: buildTreeFesCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
};
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn(heartFesSnap));
assert.deepEqual(taps, [
  { x: 423.5, y: 591.93 }, { x: 627.5, y: 591.93 }, { x: 831.5, y: 591.93 },
  { x: 62.5, y: 229 },      // judge2 (思い出で満杯にできる流行最上位)
  { x: 100, y: 100 },       // 思い出の閉じタップ
], 'FC: 同時 LA は思い出を優先し judge2 を狙う');
assert.ok(!taps.some((p) => p.x === 63.5 && p.y === 377), 'FC: judge3 は叩かない');
console.log('ok FC: フェス同時 LA は思い出優先');

// FD. フェス思い出ルールの実走: ターン 5/10、思い出 100%、ゲージ 50%
//     (buildTreeFes のバー幅) なら peek を経ずに思い出を撃つ
const fesTurnImages = (turnDigit) => [
  ...ICONS, { file: 'icon_heart_100.png' },
  { file: 'turn_number_' + turnDigit + '.png', path: '(render-hook root)/0/0/1/3/0', center: { x: 591, y: 24 } },
  { file: 'turn_number_1.png', path: '(render-hook root)/0/0/1/1/0', center: { x: 649, y: 24 } },
  { file: 'turn_number_0.png', path: '(render-hook root)/0/0/1/1/1', center: { x: 669, y: 24 } },
  { file: 'memory_appeal_gauge_value_1.png', path: '(render-hook root)/0/0/9/7/3/5/0/0', center: { x: 1039, y: 599 } },
  { file: 'memory_appeal_gauge_value_0.png', path: '(render-hook root)/0/0/9/7/3/5/0/1', center: { x: 1059, y: 599 } },
  { file: 'memory_appeal_gauge_value_0.png', path: '(render-hook root)/0/0/9/7/3/5/0/2', center: { x: 1079, y: 599 } },
];
sandbox.__scProbe.snapshotWithTree = () => gaugeSnapOfFes([0, 0, 0]);
sandbox.__scProbe.snapshot = () => gaugeSnapOfFes([0, 0, 0]);
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({ images: fesTurnImages('5'), tree: buildTreeFesCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']) }));
assert.deepEqual(taps, [
  { x: 62.5, y: 81 },       // judge1 (ゲージ最大タイの先頭)
  { x: 100, y: 100 },       // 思い出の閉じタップ
], 'FD: フェス思い出ルールで思い出を撃つ');
assert.ok(runCalls.some((f) => f[0] && f[0].tapImage === 'icon_heart_100.png'), 'FD: ハートを選択');
console.log('ok FD: フェス思い出ルール (ゲージ 50%)');

// FD2. ゲージ 30% (バー幅を絞る) では思い出を撃たず通常スキルに落ちる
sandbox.__scBattle.config.cardDetail = false;
const treeFd2 = buildTreeFesCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']);
[0, 1, 2].forEach((i) => {
  treeFd2.children[0].children[0].children[5].children[i].children[0].children[3].bounds.width = 30;
});
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({ images: fesTurnImages('5'), tree: treeFd2 }));
assert.ok(taps.length > 0 && Math.abs(taps[0].y - 591.93) < 1, 'FD2: 通常スキルの札をタップ');
assert.ok(!taps.some((p) => p.x === 100 && p.y === 100), 'FD2: 思い出は撃たない');
console.log('ok FD2: フェス思い出ルール (ゲージ不足は温存)');

// FE. フェス全観客札のスコア: 対象審査員への増加幅 (15) では単体札に
//     負ける全観客札も、全審査員の増加幅合計 (6+12+5=23) で勝つ
sandbox.__scBattle.config.cardDetail = true;
sandbox.__scBattle.config.trend = null;
const cardDetailsFE = [
  { name: 'ボーカルアピール', effect: 'Vocal3倍アピール', status: '100' },
  { name: 'ダンスアピール改', effect: '全観客にDance2倍アピール', status: '100' },
  { name: 'ビジュアルアピール', effect: 'Visual1倍アピール', status: '100' },
];
const previewIncFE = [
  { 0: 30, 1: 15, 2: 4 },
  { 0: 6, 1: 12, 2: 5 },
  { 0: 4, 1: 3, 2: 9 },
];
sandbox.__scProbe.snapshotWithTree = fesDetailSnap(cardDetailsFE, previewIncFE);
sandbox.__scProbe.snapshot = fesDetailSnap(cardDetailsFE, previewIncFE);
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: ICONS,
  tree: buildTreeFesCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.deepEqual(taps, [
  { x: 423.5, y: 591.93 }, { x: 627.5, y: 591.93 }, { x: 831.5, y: 591.93 },
  { x: 627.5, y: 591.93 },  // 勝ち札 (全観客) の打ち直し
  { x: 62.5, y: 229 },      // judge2 (プラン対象)
], 'FE: 全観客札を合計増加幅で選ぶ');
assert.equal(util.cardReads[0].score, 23, 'FE: score は全審査員の増加幅合計');
assert.ok(/全観客/.test(util.cardReads[0].detail.effect), 'FE: effect が読めている');
sandbox.__scBattle.config.gamemode = 0;
sandbox.__scBattle.config.cardDetail = false;
sandbox.__scBattle.config.stats = { vo: 100, da: 100, vi: 100 };
util.fesInfo = null;
sandbox.__scProbe.snapshot = keepSnap;
sandbox.__scProbe.snapshotWithTree = keepSnapTree;
console.log('ok FE: フェス全観客札の合計スコア');

// FG. selectMemory の競合対策: 札の詳細パネルが残っている間は
//     waitSelected が即座に通ってしまうため、思い出の詳細テキストが
//     出るまで待つ (フェス実機で審査員詳細を開いて止まった事故)
{
  const keepSnapFg = sandbox.__scProbe.snapshot;
  const keepTreeFg = sandbox.__scProbe.snapshotWithTree;
  let polls = 0;
  const snapFg = () => {
    polls++;
    const mem = polls > 3;
    return {
      images: [{ file: 'skill_detail_base.png' }],
      texts: [mem
        ? { text: '思い出アピール[Lv3]/Vocal＆Dance＆Visual12％UP[3ターン]' }
        : { text: 'ボーカルアピールI' }],
      coordinate: { logical: { width: 1136, height: 640 } },
    };
  };
  sandbox.__scProbe.snapshot = snapFg;
  sandbox.__scProbe.snapshotWithTree = snapFg;
  runCalls.length = 0;
  let fgOk;
  await drive(util.selectMemory().then((r) => { fgOk = r; }));
  assert.equal(fgOk, true, 'FG: 思い出詳細が出れば選択成功');
  assert.ok(polls >= 4, 'FG: 旧パネルの間は待ち続ける (polls=' + polls + ')');
  assert.equal(
    runCalls.filter((f) => f[0] && f[0].tapImage === 'icon_heart_100.png').length, 1,
    'FG: ハートのタップは1回だけ');
  console.log('ok FG: selectMemory は思い出詳細を待つ');

  // FG2. 思い出詳細が最後まで出なければ失敗を返す (リトライ1回)
  sandbox.__scProbe.snapshotWithTree = () => ({
    images: [{ file: 'skill_detail_base.png' }],
    texts: [{ text: 'ボーカルアピールI' }],
    coordinate: { logical: { width: 1136, height: 640 } },
  });
  sandbox.__scProbe.snapshot = sandbox.__scProbe.snapshotWithTree;
  runCalls.length = 0;
  let fg2Ok;
  await drive(util.selectMemory().then((r) => { fg2Ok = r; }));
  assert.equal(fg2Ok, false, 'FG2: 思い出詳細が出なければ失敗');
  assert.equal(
    runCalls.filter((f) => f[0] && f[0].tapImage === 'icon_heart_100.png').length, 2,
    'FG2: ハートは初回+リトライの2回');
  console.log('ok FG2: selectMemory の失敗経路');
  sandbox.__scProbe.snapshot = keepSnapFg;
  sandbox.__scProbe.snapshotWithTree = keepTreeFg;
}

// AA. デッキ取得は1回失敗したら再試行する (計2回)。
//     1回目のダイアログはスキルタブの見出しが読み込まれず (ロード中)
//     失敗し、2回目で成功する
{
  sandbox.__scBattle.stop();
  sandbox.__scBattle.config.gamemode = 0;
  sandbox.__scBattle.config.stats = null;
  const keepTapA = sandbox.__scProbe.tap;
  const keepSnapTreeA = sandbox.__scProbe.snapshotWithTree;
  let pausedA = false;
  let opens = 0;
  sandbox.__scProbe.tap = (pt) => {
    taps.push(pt);
    if (pt.x === 1098 && pt.y === 38) { pausedA = true; opens++; }
    if (pt.x === 647 && pt.y === 552) pausedA = false;
    return Promise.resolve({ changed: true });
  };
  sandbox.__scProbe.snapshotWithTree = () => {
    if (!pausedA) return {
      buttons: [{ name: 'pauseButton', path: '(render-hook root)/0/0/2', center: { x: 1098, y: 38 } }],
      texts: [], images: ICONS, tree: buildTree(true),
      coordinate: { logical: { width: 1136, height: 640 } },
    };
    if (opens >= 2) return buildPauseSnap();
    const loading = buildPauseSnap();
    loading.texts = loading.texts.filter((t) =>
      t.text !== 'プロデュースアイドル所持スキル' && t.text !== 'サポートアイドル所持スキル');
    return loading;
  };
  taps.length = 0;
  sandbox.__scBattle.start();
  const t0 = Date.now();
  while (!util.deckInfo && Date.now() - t0 < 30000) await flush();
  assert.ok(util.deckInfo, 'AA: 2回目で deckInfo が取得できる');
  assert.equal(opens, 2, 'AA: ダイアログは2回開かれた');
  assert.equal(util.deckInfo.skills.length, 8, 'AA: スキル8枚');
  sandbox.__scBattle.stop();
  sandbox.__scProbe.tap = keepTapA;
  sandbox.__scProbe.snapshotWithTree = keepSnapTreeA;
  console.log('ok AA: デッキ取得リトライ');
}

// FI. 詳細は読めても増加幅が負 (プレビューが選択に追いついていない)
//     なら少し待って読み直し、それでも負なら壊れた読みとして
//     フォールバック (従来経路) に倒す
{
  sandbox.__scBattle.config.gamemode = 0;
  sandbox.__scBattle.config.cardDetail = true;
  sandbox.__scBattle.config.stats = { vo: 100, da: 500, vi: 100 };
  sandbox.__scBattle.config.trend = null;
  util.mode = 2;
  const negSnap = () => {
    const s = detailSnapZ();
    s.tree = gaugeTreeZ({ 0: -5, 1: 0, 2: 0 });
    return s;
  };
  sandbox.__scProbe.snapshotWithTree = negSnap;
  sandbox.__scProbe.snapshot = negSnap;
  taps.length = 0; runCalls.length = 0;
  util.lastfail = Date.now() - 2000;
  await drive(util.run1turn({
    images: ICONS,
    tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
  }));
  assert.deepEqual(taps, [
    { x: 423.45, y: 584.93 }, // 札詳細は読めたが増加幅が負で棄却
    { x: 523.45, y: 584.93 }, // 従来経路で Da 札
    { x: 140, y: 220 },
  ], 'FI: 増加幅が負ならフォールバック');
  sandbox.__scBattle.config.cardDetail = false;
  sandbox.__scBattle.config.stats = null;
  sandbox.__scProbe.snapshot = keepSnap;
  sandbox.__scProbe.snapshotWithTree = keepSnapTree;
  console.log('ok FI: 増加幅が負なら読みを棄却');
}

// FJ. パッシブスキルのカットイン演出中はタップがブロックされるので、
//     演出が終わるまで待ってから通常どおり打つ (彼の実機スナップ:
//     passive_skill_base_normal.png + フラッシュラインのオーバーレイ)
{
  sandbox.__scBattle.config.gamemode = 0;
  sandbox.__scBattle.config.cardDetail = true;
  sandbox.__scBattle.config.stats = { vo: 100, da: 100, vi: 100 };
  sandbox.__scBattle.config.trend = null;
  util.mode = 2;
  const cutinSnap = {
    images: ICONS.concat([{ file: 'passive_skill_base_normal.png', path: '(render-hook root)/0/0/14/2', center: { x: 530, y: 450 } }]),
    texts: [], tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
    coordinate: { logical: { width: 1136, height: 640 } },
  };
  assert.equal(util.passiveCutinShown(cutinSnap), true, 'FJ: カットインを検出する');
  assert.equal(util.passiveCutinShown({ images: ICONS, texts: [] }), false, 'FJ: 通常画面はカットインではない');
  const fullSnapFJ = {
    images: ICONS, texts: [],
    tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
    coordinate: { logical: { width: 1136, height: 640 } },
  };
  let pollsFJ = 0;
  const gatedSnap = () => {
    pollsFJ++;
    if (pollsFJ <= 2) return cutinSnap;
    const last = taps[taps.length - 1];
    const isCardTap = !!last && last.y === 584.93 &&
      [423.45, 523.45, 623.45].includes(last.x);
    if (!isCardTap) return fullSnapFJ;
    const d = detailSnap();
    // 実機のスナップには手札アイコンも含まれる (detailSnap 単体は詳細のみ)
    return Object.assign({}, d, { images: ICONS.concat(d.images) });
  };
  sandbox.__scProbe.snapshotWithTree = gatedSnap;
  sandbox.__scProbe.snapshot = gatedSnap;
  taps.length = 0; runCalls.length = 0;
  util.lastfail = Date.now() - 2000;
  await drive(util.run1turn(cutinSnap));
  assert.ok(pollsFJ >= 3, 'FJ: 演出が終わるまで待った');
  assert.deepEqual(taps, [
    { x: 423.45, y: 584.93 }, { x: 523.45, y: 584.93 }, { x: 623.45, y: 584.93 },
    { x: 423.45, y: 584.93 }, // 勝ち札 (Vo) の打ち直し
    { x: 140, y: 220 },
  ], 'FJ: 演出終了後に通常どおり打つ');
  sandbox.__scBattle.config.cardDetail = false;
  sandbox.__scBattle.config.stats = null;
  sandbox.__scProbe.snapshot = keepSnap;
  sandbox.__scProbe.snapshotWithTree = keepSnapTree;
  console.log('ok FJ: カットイン中は待つ');
}

// FJ2. ターン表示演出 (concert_turn_disp) もタップをブロックするので
//      同じく終わるまで待つ (彼の実機スナップ /fesMatchConcert)
{
  sandbox.__scBattle.config.gamemode = 0;
  sandbox.__scBattle.config.cardDetail = true;
  sandbox.__scBattle.config.stats = { vo: 100, da: 100, vi: 100 };
  sandbox.__scBattle.config.trend = null;
  util.mode = 2;
  const turnDispSnap = {
    images: ICONS.concat([{ file: 'ae/grade_fes/concert_turn_disp/images/band_base_pink.png', path: '(render-hook root)/0/0/13/0/0/0/0/0', center: { x: 511, y: 409 } }]),
    texts: [], tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
    coordinate: { logical: { width: 1136, height: 640 } },
  };
  assert.equal(util.turnDispShown(turnDispSnap), true, 'FJ2: ターン表示を検出する');
  assert.equal(util.overlayBlockingShown(turnDispSnap), true, 'FJ2: オーバーレイ判定');
  assert.equal(util.overlayBlockingShown({ images: ICONS, texts: [] }), false, 'FJ2: 通常画面は素通り');
  const fullSnapFJ2 = {
    images: ICONS, texts: [],
    tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
    coordinate: { logical: { width: 1136, height: 640 } },
  };
  let pollsFJ2 = 0;
  const gatedSnap2 = () => {
    pollsFJ2++;
    if (pollsFJ2 <= 2) return turnDispSnap;
    const last = taps[taps.length - 1];
    const isCardTap = !!last && last.y === 584.93 &&
      [423.45, 523.45, 623.45].includes(last.x);
    if (!isCardTap) return fullSnapFJ2;
    const d = detailSnap();
    return Object.assign({}, d, { images: ICONS.concat(d.images) });
  };
  sandbox.__scProbe.snapshotWithTree = gatedSnap2;
  sandbox.__scProbe.snapshot = gatedSnap2;
  taps.length = 0; runCalls.length = 0;
  util.lastfail = Date.now() - 2000;
  await drive(util.run1turn(turnDispSnap));
  assert.ok(pollsFJ2 >= 3, 'FJ2: 演出が終わるまで待った');
  assert.deepEqual(taps, [
    { x: 423.45, y: 584.93 }, { x: 523.45, y: 584.93 }, { x: 623.45, y: 584.93 },
    { x: 423.45, y: 584.93 },
    { x: 140, y: 220 },
  ], 'FJ2: ターン表示の終了後に通常どおり打つ');
  sandbox.__scBattle.config.cardDetail = false;
  sandbox.__scBattle.config.stats = null;
  sandbox.__scProbe.snapshot = keepSnap;
  sandbox.__scProbe.snapshotWithTree = keepSnapTree;
  console.log('ok FJ2: ターン表示中は待つ');
}

// FK. フェスの手札には 10001〜10003 以外のアイコン (10018 等) の札が
//     混ざる。アイコンから属性が分からない札は詳細パネルの属性アイコン
//     (skillcard_icon_status_*) から補い、詳細読みを止めない
{
  sandbox.__scBattle.config.gamemode = 0;
  sandbox.__scBattle.config.cardDetail = true;
  sandbox.__scBattle.config.stats = { vo: 100, da: 100, vi: 100 };
  sandbox.__scBattle.config.trend = null;
  util.mode = 2;
  const cardDetailsFK = [
    { name: 'ボーカルアピール', effect: 'Vocal3倍アピール', status: '100', attrIcon: 'skillcard_icon_status_vocal.png' },
    { name: 'ダンスアピールIV', effect: 'Dance2.5倍アピール', status: '630', attrIcon: 'skillcard_icon_status_dance.png' },
    { name: 'ビジュアルアピール', effect: 'Visual1倍アピール', status: '100', attrIcon: 'skillcard_icon_status_visual.png' },
  ];
  const detailSnapFK = () => {
    const last = taps[taps.length - 1];
    const idx = Math.round((last.x - 423.45) / 100);
    const d = cardDetailsFK[idx];
    return {
      images: [
        { file: 'skill_detail_base.png', path: '(render-hook root)/0/0/6/0/0/0/0', center: { x: 451, y: 210 }, bounds: { x: 305, y: 134, width: 292, height: 152 } },
        { file: d.attrIcon, path: '(render-hook root)/0/0/6/0/0/4/0', center: { x: 527, y: 376 } },
      ],
      texts: [
        { text: d.name, path: '(render-hook root)/0/0/6/0/0/2', center: { x: 381, y: 215 } },
        { text: d.effect, path: '(render-hook root)/0/0/6/0/0/3', center: { x: 389, y: 238 } },
        { text: d.status, path: '(render-hook root)/0/0/6/0/0/4/1', center: { x: 469, y: 154 } },
      ],
      coordinate: { logical: { width: 1136, height: 640 } },
    };
  };
  sandbox.__scProbe.snapshotWithTree = detailSnapFK;
  sandbox.__scProbe.snapshot = detailSnapFK;
  taps.length = 0; runCalls.length = 0;
  util.lastfail = Date.now() - 2000;
  await drive(util.run1turn({
    images: ICONS,
    tree: buildTreeCards(['active_skills/icon/10001.png', 'active_skills/icon/10018.png', 'active_skills/icon/10003.png']),
  }));
  // 計算式: Vo 100x3=300 / Da(10018) 630x2.5x2(Excellent)=3150 / Vi 100x1=100
  assert.deepEqual(taps, [
    { x: 423.45, y: 584.93 }, { x: 523.45, y: 584.93 }, { x: 623.45, y: 584.93 },
    { x: 523.45, y: 584.93 }, // 勝ち札 (10018 の Da 札) の打ち直し
    { x: 140, y: 220 },
  ], 'FK: 10018 の札も詳細読みして選ぶ');
  assert.equal(util.cardReads[0].attr, 2, 'FK: 属性は詳細パネルから補った');
  assert.equal(util.cardReads[0].detail.name, 'ダンスアピールIV', 'FK: 詳細が読めている');
  sandbox.__scBattle.config.cardDetail = false;
  sandbox.__scBattle.config.stats = null;
  sandbox.__scProbe.snapshot = keepSnap;
  sandbox.__scProbe.snapshotWithTree = keepSnapTree;
  console.log('ok FK: 未知アイコンの札は詳細の属性で読む');
}

console.log('BATTLE GATES TESTS PASSED');

// (ツリーは既存の buildTreeFesCards を使う)
// U. フェス: 属性がアイコンからも詳細パネルからも分からない札 (10018 等) が
//    あっても、詳細読みを丸ごと棄却せず、その札は Excellent なしで計算して
//    全札読み切り、勝ち札を打つ (以前はその札で読みが止まり打てなかった)
sandbox.__scBattle.config.gamemode = 1;
sandbox.__scBattle.config.cardDetail = true;
sandbox.__scBattle.config.stats = { vo: 100, da: 100, vi: 100 };
sandbox.__scBattle.config.trend = null;
util.mode = 3;
const cardDetailsU = [
  { name: '謎アピール', effect: 'Visual1倍アピール', status: '100', attrIcon: null },
  { name: 'ダンスアピールI', effect: 'Dance1倍アピール', status: '100', attrIcon: 'skillcard_icon_status_dance.png' },
  { name: 'ビジュアルアピールIII', effect: 'Visual3倍アピール', status: '100', attrIcon: 'skillcard_icon_status_visual.png' },
];
const detailSnapU = () => {
  const last = taps[taps.length - 1];
  const idx = Math.round((last.x - 423.5) / 204);
  const d = cardDetailsU[idx];
  const images = [{ file: 'skill_detail_base.png', path: '(render-hook root)/0/0/6/0/0/0/0', center: { x: 451, y: 210 }, bounds: { x: 305, y: 134, width: 292, height: 152 } }];
  if (d.attrIcon) images.push({ file: d.attrIcon, path: '(render-hook root)/0/0/6/0/0/5', center: { x: 330, y: 160 } });
  return {
    images,
    texts: [
      { text: d.name, path: '(render-hook root)/0/0/6/0/0/2', center: { x: 381, y: 215 } },
      { text: d.effect, path: '(render-hook root)/0/0/6/0/0/3', center: { x: 389, y: 238 } },
      { text: d.status, path: '(render-hook root)/0/0/6/0/0/4/1', center: { x: 469, y: 154 } },
    ],
    coordinate: { logical: { width: 1136, height: 640 } },
  };
};
sandbox.__scProbe.snapshotWithTree = detailSnapU;
sandbox.__scProbe.snapshot = detailSnapU;
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: ICONS,
  tree: buildTreeFesCards(['active_skills/icon/10018.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.deepEqual(taps, [
  { x: 423.5, y: 591.93 }, { x: 627.5, y: 591.93 }, { x: 831.5, y: 591.93 },
  { x: 63.5, y: 377 },
], 'U: 属性不明の札があっても全札読んで打ち、審査員3を叩く');
assert.ok(sandbox.__scBattle.status().log.some((l) => l.msg.includes('属性が分からない札')), 'U: 属性不明がログに残る');
console.log('ok U: 属性不明の札でも詳細読みを棄却しない (フェス)');

// V. 打てる札が決まらない手札 (属性不明アイコンのみ + stats なし) では
//    例外で止めず、見送りをログして lock を解放し、次のターンに進める
sandbox.__scBattle.config.cardDetail = false;
sandbox.__scBattle.config.stats = null;
sandbox.__scProbe.snapshotWithTree = keepSnapTree;
sandbox.__scProbe.snapshot = keepSnap;
taps.length = 0; runCalls.length = 0;
util.lastfail = Date.now() - 2000;
await drive(util.run1turn({
  images: ICONS,
  tree: buildTreeFesCards(['active_skills/icon/10018.png', 'active_skills/icon/10019.png', 'active_skills/icon/10020.png']),
}));
assert.equal(taps.length, 0, 'V: 打てる札が無ければタップしない');
assert.equal(util.run1turn.locked, false, 'V: run1turn の lock が解放される');
assert.ok(sandbox.__scBattle.status().log.some((l) => l.msg.includes('打てる札が決まらない')), 'V: 見送りがログに残る');
sandbox.__scBattle.config.stats = { vo: 100, da: 500, vi: 100 };
util.mode = 2;
util.lastfail = Date.now() - 2000;
taps.length = 0;
await drive(util.run1turn({
  images: ICONS,
  tree: buildTreeFesCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
}));
assert.ok(taps.some((t) => t.x === 62.5 && t.y === 229), 'V: 次のターンで審査員2を叩ける (lock 漏れなし)');
sandbox.__scBattle.config.gamemode = 0;
console.log('ok V: 打てる札が決まらなくても止まらない');

// X. 増加幅が負のままなら詳細読みを中止し、調査用に 1回目/2回目の
//    プレビュー (cur/pv/inc) をデバッグログへ残す (フェス2ターン目以降の不具合調査)
{
  sandbox.__scBattle.config.gamemode = 1;
  sandbox.__scBattle.config.cardDetail = true;
  sandbox.__scBattle.config.stats = { vo: 100, da: 500, vi: 100 };
  sandbox.__scBattle.config.trend = null;
  util.mode = 2;
  const detailsX = [
    { name: 'ボーカルアピール', effect: 'Vocal1倍アピール', status: '100' },
    { name: 'ダンスアピール', effect: 'Dance1倍アピール', status: '500' },
    { name: 'ビジュアルアピール', effect: 'Visual1倍アピール', status: '100' },
  ];
  const incX = [[-5, 3, 3], [5, 5, 5], [5, 5, 5]]; // 1枚目だけ Vo が負
  sandbox.__scProbe.snapshotWithTree = fesDetailSnap(detailsX, incX);
  sandbox.__scProbe.snapshot = fesDetailSnap(detailsX, incX);
  taps.length = 0; runCalls.length = 0;
  util.lastfail = Date.now() - 2000;
  await drive(util.run1turn({
    images: ICONS,
    tree: buildTreeFesCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
  }));
  const logs = sandbox.__scBattle.status().log.map((l) => l.msg);
  assert.ok(logs.some((m) => m.includes('増加幅が負のままのため、詳細読みを中止する')), 'X: 中止がログに残る');
  const dbg = logs.find((m) => m.includes('札詳細デバッグ') && m.includes('gamemode 1'));
  assert.ok(dbg, 'X: このシナリオ (gamemode 1) のデバッグログが出る');
  assert.ok(dbg.includes('1枚目 ボーカルアピール') && dbg.includes('対象 2'), 'X: 文脈 (札/対象) が入る: ' + dbg);
  assert.ok(dbg.includes('1回目 Vo:cur10/pv5/inc-5 Da:cur10/pv13/inc3') && dbg.includes('2回目 Vo:cur10/pv5/inc-5'), 'X: 1回目/2回目の cur/pv/inc が入る: ' + dbg);
  assert.ok(taps.some((t) => t.x === 62.5 && t.y === 229), 'X: 中止後はフォールバックで審査員2を叩く');
  sandbox.__scBattle.config.cardDetail = false;
  sandbox.__scBattle.config.stats = null;
  sandbox.__scProbe.snapshot = keepSnap;
  sandbox.__scProbe.snapshotWithTree = keepSnapTree;
  console.log('ok X: 増加幅が負の中止にデバッグログ (cur/pv/inc)');
}

// X2. 満杯 (撃破済み) 審査員のプレビューが負でも詳細読みは中止しない
//     (2026-11-24 実機ログ: 倒した直後の審査員だけ cur100 で負になる)
{
  sandbox.__scBattle.config.gamemode = 1;
  sandbox.__scBattle.config.cardDetail = true;
  sandbox.__scBattle.config.stats = { vo: 100, da: 500, vi: 100 };
  sandbox.__scBattle.config.trend = null;
  util.mode = 2;
  const detailsX2 = [
    { name: 'ボーカルアピール', effect: 'Vocal1倍アピール', status: '100' },
    { name: 'ダンスアピール', effect: 'Dance1倍アピール', status: '500' },
    { name: 'ビジュアルアピール', effect: 'Visual1倍アピール', status: '100' },
  ];
  const incX2 = [[10, 20, -56], [10, 30, -56], [10, 25, -56]]; // Vi は満杯で負
  const cursX2 = [[10, 10, 100], [10, 10, 100], [10, 10, 100]];
  sandbox.__scProbe.snapshotWithTree = fesDetailSnap(detailsX2, incX2, cursX2);
  sandbox.__scProbe.snapshot = fesDetailSnap(detailsX2, incX2, cursX2);
  const abortBefore = sandbox.__scBattle.status().log.filter((l) => l.msg.includes('増加幅が負のまま')).length;
  taps.length = 0; runCalls.length = 0;
  util.lastfail = Date.now() - 2000;
  await drive(util.run1turn({
    images: ICONS,
    tree: buildTreeFesCards(['active_skills/icon/10001.png', 'active_skills/icon/10002.png', 'active_skills/icon/10003.png']),
  }));
  const abortAfter = sandbox.__scBattle.status().log.filter((l) => l.msg.includes('増加幅が負のまま')).length;
  assert.equal(abortAfter, abortBefore, 'X2: 満杯審査員の負では中止しない');
  assert.ok(sandbox.__scBattle.status().log.some((l) => l.msg.includes('札詳細')), 'X2: 詳細読みが通る');
  assert.ok(taps.some((t) => t.x === 627.5 && t.y === 591.93), 'X2: Da プレビュー最大の2枚目を選ぶ');
  assert.ok(taps.some((t) => t.x === 62.5 && t.y === 229), 'X2: 審査員2を叩く');
  sandbox.__scBattle.config.cardDetail = false;
  sandbox.__scBattle.config.stats = null;
  sandbox.__scProbe.snapshot = keepSnap;
  sandbox.__scProbe.snapshotWithTree = keepSnapTree;
  console.log('ok X2: 満杯審査員の負プレビューは無視して読みが通る');
}

// W. ポーズ画面 (デッキ一覧) が開いていたら resumeButton で閉じて継続する
//    (実機スナップショット test/fixtures/fes-pause-deck.json で検証)
{
  const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/fes-pause-deck.json', import.meta.url), 'utf8'));
  assert.equal(util.pauseDialogShown(fixture), true, 'W: 実機スナップショットでポーズ判定が立つ');
  assert.equal(util.pauseDialogShown({ images: ICONS }), false, 'W: 通常のバトル画面では立たない');
  taps.length = 0; runCalls.length = 0;
  await drive(util.run1turn({ images: fixture.images, buttons: fixture.buttons, tree: buildTree(false) }));
  assert.deepEqual(taps, [{ x: 647, y: 552 }], 'W: resumeButton をタップして閉じる');
  assert.ok(sandbox.__scBattle.status().log.some((l) => l.msg.includes('ポーズ画面')), 'W: 閉じたことがログに残る');
  console.log('ok W: ポーズ画面は閉じて継続 (フェス実機スナップショット)');
}

// X. スキルレイヤーがツリーに無い (詳細を開いた直後などの再構成中) 場合、
//    例外 (undefined の .visible) で落ちずに見送る (lastfail が立つ)。
//    以前は run1turn の入口ゲートで毎 tick 落ちて固まっていた
{
  sandbox.__scBattle.config.gamemode = 0;
  sandbox.__scBattle.config.memory = 'la';
  const broken = buildTree(true);
  broken.children[0].children[0].children.pop(); // skillLayer (/0/0/8) を欠落させる
  taps.length = 0; runCalls.length = 0;
  util.lastfail = 0;
  let threw = null;
  try {
    await drive(util.run1turn({ images: ICONS, tree: broken }));
  } catch (e) { threw = e; }
  assert.equal(threw, null, 'X: 例外を投げない');
  assert.equal(taps.length, 0, 'X: タップしない');
  assert.ok(util.lastfail > 0, 'X: lastfail が立つ');
  // fes 側 (skillLayer /0/0/9) も同様
  sandbox.__scBattle.config.gamemode = 1;
  const brokenFes = buildTreeFes(true);
  brokenFes.children[0].children[0].children.pop();
  util.lastfail = 0;
  threw = null;
  try {
    await drive(util.run1turn({ images: ICONS, tree: brokenFes }));
  } catch (e) { threw = e; }
  assert.equal(threw, null, 'X: fes でも例外を投げない');
  assert.ok(util.lastfail > 0, 'X: fes でも lastfail が立つ');
  sandbox.__scBattle.config.gamemode = 0;
  console.log('ok X: スキルレイヤー欠落時は例外でなく見送る');
}

// HLUI: 最初に state / log の 2 セクション。state は publish で差し替え、log は blog が積む
{
  if (sandbox.__scBattle.status().running) sandbox.__scBattle.stop();
  sandbox.__scBattle.start();
  const tab = hluiTabs['sc-battle'];
  assert.ok(tab, 'HLUI: タブが作られる');
  const state = tab.content.find((n) => n.id === 'state');
  const log = tab.content.find((n) => n.id === 'log');
  assert.ok(state && Array.isArray(state.section), 'HLUI: state セクションがある');
  assert.ok(log && Array.isArray(log.section), 'HLUI: log セクションがある');
  assert.ok(state.section.some((n) => n.text === 'sc-battle'), 'HLUI: state に状態行が入る');
  assert.ok(log.section.some((n) => typeof n.text === 'string' && n.text.includes('開始')), 'HLUI: blog (開始) が log に積まれる');
  sandbox.__scBattle.stop();
  console.log('ok: HLUI state / log セクション (sc-battle)');
}
