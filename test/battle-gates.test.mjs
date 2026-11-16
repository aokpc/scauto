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

// O. fes ではデッキ取得をしない
sandbox.__scBattle.config.gamemode = 1;
taps.length = 0;
sandbox.__scBattle.start();
await flush(); await flush();
assert.equal(util.deckInfo, null, 'O: fes では取得しない');
assert.ok(!taps.some((p) => p.x === 1098 && p.y === 38), 'O: pauseButton を押さない');
sandbox.__scBattle.stop();
sandbox.__scBattle.config.gamemode = 0;
sandbox.__scProbe.tap = origTap;
sandbox.__scProbe.snapshotWithTree = origSnapWithTree;
console.log('ok O: fes ではデッキ取得なし');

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

console.log('BATTLE GATES TESTS PASSED');
