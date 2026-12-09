// shinycolors-tools.user.js の autoEvolution
// (__scProbe.tools.autoEvolution) のモック検証。本体は
// scripts/autoEvolution.js で、tool/build-tools.mjs が生成した
// userscript を読み込む。
// 画面遷移を座標タップで駆動するステートマシンで再現する。
//   - プロデュース: カード A (素材あり) → max → 特訓 → 確認 → 結果を
//     閉じて一覧へ。特訓したカードは一覧から消える
//   - プロデュース: カード B (選択数 0) → スキップされ、一覧に残るが
//     再試行ループにはならない
//   - サポート: タブを切り替えてカード C を特訓し、一覧が空になる
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../shinycolors-tools.user.js', import.meta.url), 'utf8');

class El {
  constructor() { this.style = {}; this.children = []; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}

const B = (name, x, y, extra) => Object.assign(
  { name, id: name, center: { x, y }, labels: [], bounds: { x: x - 40, y: y - 20, width: 80, height: 40 } }, extra);
const TEX = (file, x, y) => B(null, x, y, { id: 'tex:' + file });
const IMG = (file, x, y) => ({ file, center: { x, y }, bounds: { x: x - 40, y: y - 20, width: 80, height: 40 } });

const tabs = {
  produce: [
    { id: '1020010010', rows: [2] },
    { id: '1020020010', rows: [0] },
  ],
  support: [
    { id: '2020010010', rows: [3] },
    { id: '2020020010', rows: [0, 1] }, // 同カード 0 + はづき 1 の 2 行
    { id: '2020030010', rows: [0, 1], needsCheck: true }, // はづき確認チェックあり
  ],
};
let screen = 'list'; // list | exec | confirm | result
let tab = 'produce';
let current = null; // 実行画面のカード
let selectedRows = [];
let checked = false; // 確認ダイアログの「特訓を有効にする」チェック
const tapCalls = [];
const evoTaps = []; // evolutionButton を押したカード
const maxTaps = []; // maxButton を押した行 (y)
const checkTaps = []; // 「特訓を有効にする」チェックを押した回数

function iconId(kind, id) {
  return 'tex:images/content/' + (kind === 'support' ? 'support_idols' : 'idols') + '/icon/abcd_' + id + '.png';
}

function listSnapshot() {
  const buttons = tabs[tab].map((c, i) => B(null, 285 + (i % 7) * 123, 227 + Math.floor(i / 7) * 137, { id: iconId(tab, c.id) }));
  buttons.push(TEX('back_button.png', 51, 589));
  return {
    scene: { path: '/evolution' },
    texts: [{ text: '特訓アイドル選択', center: { x: 134, y: 35 } }],
    images: [
      IMG(tab === 'produce' ? 'idol_button_on.png' : 'idol_button.png', 90, 115),
      IMG(tab === 'support' ? 'support_idol_button_on.png' : 'support_idol_button.png', 90, 191),
    ],
    buttons,
    candidates: [B('userIdol', 90, 115), B('userSupportIdol', 90, 191)],
  };
}

function execSnapshot() {
  const buttons = [
    B('evolutionButton', 1044, 589), B('clearButton', 872, 589),
    TEX('back_button.png', 51, 589),
  ];
  const texts = [];
  current.rows.forEach((r, i) => {
    buttons.push(B('maxButton', 1038, 159 + i * 114), B('minusButton', 749, 159 + i * 114), B('plusButton', 966, 159 + i * 114));
    texts.push({ text: String(selectedRows[i] || 0), center: { x: 859, y: 161 + i * 114 } });
  });
  if (screen === 'confirm') {
    buttons.push(TEX('evolution_start_button.png', 657, 452), TEX('cancel_button.png', 479, 452));
    if (current.needsCheck) buttons.push(B('check', 563, 420));
  }
  if (screen === 'result') buttons.push(TEX('close_button.png', 568, 381));
  if (screen === 'result') texts.push({ text: '特訓結果', center: { x: 412, y: 161 } });
  return { scene: { path: '/evolution' }, texts, images: [], buttons, candidates: [] };
}

function snapshot() { return screen === 'list' ? listSnapshot() : execSnapshot(); }

function handleTap(pt) {
  tapCalls.push({ x: pt.x, y: pt.y, screen, tab });
  const at = (x, y) => pt.x === x && pt.y === y;
  if (screen === 'list') {
    if (at(90, 115)) { tab = 'produce'; return; }
    if (at(90, 191)) { tab = 'support'; return; }
    const s = listSnapshot();
    const icon = s.buttons.find((b) => b.center.x === pt.x && b.center.y === pt.y && String(b.id).indexOf('/icon/') >= 0);
    if (icon) {
      const m = /(\d{10})\.png/.exec(icon.id);
      current = tabs[tab].find((c) => c.id === m[1]);
      selectedRows = current.rows.map(() => 0);
      screen = 'exec';
    }
    return;
  }
  const rowIdx = [159, 273].indexOf(pt.y);
  if (pt.x === 1038 && rowIdx >= 0 && current.rows[rowIdx] !== undefined) {
    maxTaps.push(pt.y);
    selectedRows[rowIdx] = current.rows[rowIdx]; // maxButton (行ごと)
    return;
  }
  if (at(1044, 589) && screen === 'exec') {
    evoTaps.push(current.id);
    if (selectedRows.reduce((a, b) => a + b, 0) > 0) screen = 'confirm';
    return;
  } // evolutionButton
  if (at(563, 420) && screen === 'confirm' && current.needsCheck) { checkTaps.push(1); checked = true; return; }
  if (at(657, 452) && screen === 'confirm') {
    if (current.needsCheck && !checked) return; // チェックなしでは開始できない
    tabs[tab] = tabs[tab].filter((c) => c !== current);
    selectedRows = current.rows.map(() => 0);
    checked = false;
    screen = 'result';
    return;
  }
  if (at(568, 381) && screen === 'result') { screen = 'exec'; return; } // close result
  if (at(51, 589) && screen === 'exec') { screen = 'list'; return; } // back
}

const sandbox = {
  __scProbe: {
    contexts: null,
    tools: {},
    getConsole: () => ({ log: () => {} }),
    evalConditions: () => false,
    run: () => Promise.resolve({ status: 'done' }),
    tap(pt) { handleTap(pt); return Promise.resolve(); },
    swipe() { return Promise.resolve(); },
    snapshot() { return snapshot(); },
    snapshotWithTree() { return snapshot(); },
  },
  document: {
    body: new El(),
    createElement: () => new El(),
    addEventListener() {},
  },
  setInterval() { return 1; },
  clearInterval() {},
  setTimeout(cb) { cb(); return 1; },
  clearTimeout() {},
  Date, console,
};
sandbox.window = sandbox;
sandbox.unsafeWindow = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

assert.equal(typeof sandbox.__scProbe.tools.autoEvolution, 'function', 'tools.autoEvolution が登録されている');
assert.equal(sandbox.__scProbe.tools.autoEvolution.args.produce, 'bool[true]', 'args.produce は bool[true]');
assert.equal(sandbox.__scProbe.tools.autoEvolution.args.support, 'bool[true]', 'args.support は bool[true]');

const result = await sandbox.__scProbe.tools.autoEvolution({ args: {}, log: () => {} });

assert.deepEqual(result.produce, ['1020010010'], 'プロデュースのカード A を特訓: ' + JSON.stringify(result));
assert.deepEqual(result.support, ['2020010010'], 'サポートのカード C のみ特訓: ' + JSON.stringify(result));
// はづき行しかない (同カード 0 枚) D・E はアイテムを使わずスキップ
assert.deepEqual(result.skipped, ['1020020010', '2020020010', '2020030010'], 'B・D・E はスキップ: ' + JSON.stringify(result));
assert.equal(result.error, undefined, 'エラーなし');
// evolutionButton を押したのは特訓できたカードだけ
assert.deepEqual(evoTaps, ['1020010010', '2020010010'], 'evolutionButton は A・C のみ: ' + JSON.stringify(evoTaps));
// はづき行 (2 行目, y=273) の maxButton は押していない / チェックも入れていない
assert.ok(maxTaps.every((y) => y === 159), 'maxButton は同カード行 (y=159) のみ: ' + JSON.stringify(maxTaps));
assert.deepEqual(checkTaps, [], '「特訓を有効にする」チェックは入れていない');

console.log('auto-evolution.test.mjs: ok');
