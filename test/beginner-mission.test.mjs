// shinycolors-tools.user.js の beginnerMission
// (__scProbe.tools.beginnerMission) のモック検証。本体は
// scripts/beginnerMission.js で、tool/build-tools.mjs が生成した
// userscript を読み込む。
// 画面遷移を座標タップで駆動するステートマシンで再現する。
//   - セル 1: 達成済み + 受取可能 → 受取フロー (詳細 receive →
//     達成ダイアログ receive → 報酬ダイアログ OK) で受け取る
//   - セル 2: 未達成 → ジャンプ先のガイダンス (吹き出し → 指さし) を
//     辿ると達成ポップアップ → to_button でボードへ戻り、受け取る
//   - セル 3: ロック → 詳細ボタンしか出ないので対象外 (stopped: locked)
//   - セル 4: 未達成 → ジャンプ先にバナーしか無い (ガイダンスなし)
//     ので進めずに戻る (stopped: no-guidance)
//   - セル 25: 未達成だが詳細にボタンなし → 対象外 (stopped: no-button)
//   - セル 5-24: 達成済み (受取済み) → 対象外
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../shinycolors-tools.user.js', import.meta.url), 'utf8');

class El {
  constructor() { this.style = {}; this.children = []; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}

const XS = [405, 559, 713, 867, 1021];
const YS = [88, 181, 274, 367, 460];
const cellCenter = (n) => ({ x: XS[(n - 1) % 5], y: YS[Math.floor((n - 1) / 5)] });
const B = (name, x, y, extra) => Object.assign(
  { name, id: name, center: { x, y }, labels: [], bounds: { x: x - 40, y: y - 20, width: 80, height: 40 } }, extra);
const IMG = (file, x, y, w, h) => ({ file, center: { x, y }, bounds: { x: x - (w || 40) / 2, y: y - (h || 40) / 2, width: w || 40, height: h || 40 } });

// セルの状態 (テストシナリオ)
const cells = {};
for (let n = 1; n <= 25; n++) cells[n] = { achieved: true, claimable: false, locked: false };
cells[1] = { achieved: true, claimable: true, locked: false };
cells[2] = { achieved: false, claimable: false, locked: false };
cells[3] = { achieved: false, claimable: false, locked: true };
cells[4] = { achieved: false, claimable: false, locked: false };
cells[25] = { achieved: false, claimable: false, locked: false }; // 詳細にボタンなし

let screen = 'board';
let selected = 11;
const tapCalls = [];

function boardSnapshot() {
  const images = [];
  const buttons = [];
  for (let n = 1; n <= 25; n++) {
    const c = cellCenter(n);
    images.push(IMG('images/content/beginner_missions/stamp_button/' + String(n).padStart(3, '0') + '.png', c.x, c.y, 140, 86));
    if (cells[n].achieved) images.push(IMG('stamp_mission_clear.png', c.x, c.y, 100, 60));
    if (cells[n].claimable) images.push(IMG('stamp_clear_mark.png', c.x + 62, c.y - 29, 36, 36));
    if (cells[n].locked) images.push(IMG('stamp_misson_lock.png', c.x + 63, c.y - 32, 36, 40));
    buttons.push(B(null, c.x, c.y, { id: 'path:(render-hook root)/0/3/1/' + n }));
  }
  buttons.push(B(null, 51, 589, { id: 'tex:back_button.png' }));
  // 詳細パネルの操作ボタン (選択中セルで変わる)
  if (selected && cells[selected].claimable) {
    buttons.push(B(null, 1022, 573, { id: 'tex:receive_button.png' }));
  } else if (selected && cells[selected].locked) {
    buttons.push(B(null, 1022, 573, { id: 'tex:detail_button.png' }));
  } else if (selected && !cells[selected].achieved && selected !== 25) {
    buttons.push(B(null, 1022, 573, { id: 'tex:to_training_button.png' }));
  }
  return { scene: { path: '/beginnerMission/3' }, texts: [], images, buttons, candidates: [] };
}

const SCREENS = {
  claimDialog: () => ({
    scene: { path: '/beginnerMission/3' }, texts: [],
    images: [], buttons: [B(null, 568, 550, { id: 'tex:receive_button.png' })], candidates: [],
  }),
  rewardDialog: () => ({
    scene: { path: '/beginnerMission/3' }, texts: [],
    images: [], buttons: [B(null, 568, 463, { id: 'tex:ok_button.png' })], candidates: [],
  }),
  // セル 2 のジャンプ先: 吹き出し (navi) のみ
  guide1: () => ({
    scene: { path: '/training' },
    texts: [{ text: 'トレーニングしたいアイドルを選択します', center: { x: 600, y: 560 } }],
    images: [
      IMG('beginner_mission_navigation_tutorial_base.png', 718, 32, 656, 64),
      IMG('navi_icon.png', 191, 560, 142, 136),
    ],
    buttons: [B(null, 51, 589, { id: 'tex:back_button.png' })], candidates: [],
  }),
  // 吹き出しを送ると指さしが出る。指先 (較正: 左端 x+0.05w, 上端 y+0.10h)
  // = (315,262) はカードアイコン (237-333, 164-260 + 余白 8) に入る
  guide2: () => ({
    scene: { path: '/training' },
    texts: [],
    images: [
      IMG('beginner_mission_navigation_tutorial_base.png', 718, 32, 656, 64),
      IMG('finger_left.png', 379, 298, 140, 90),
      IMG('images/content/support_idols/icon/aaa_2030150020.png', 285, 212, 96, 96),
    ],
    buttons: [B(null, 51, 589, { id: 'tex:back_button.png' })], candidates: [],
  }),
  achPopup: () => ({
    scene: { path: '/training' },
    texts: [{ text: '初心者ミッション達成', center: { x: 568, y: 300 } }],
    images: [],
    buttons: [
      B(null, 479, 439, { id: 'tex:ok_button.png' }),
      B(null, 657, 439, { id: 'tex:images/content/beginner_missions/to_button/003.png' }),
    ],
    candidates: [],
  }),
  // セル 4 のジャンプ先: バナーだけでガイダンスなし
  guideStop: () => ({
    scene: { path: '/somewhere' },
    texts: [],
    images: [IMG('beginner_mission_navigation_tutorial_base.png', 718, 32, 656, 64)],
    buttons: [B(null, 51, 589, { id: 'tex:back_button.png' })], candidates: [],
  }),
};

function snapshot() {
  if (screen === 'board') return boardSnapshot();
  return SCREENS[screen]();
}

function handleTap(pt) {
  tapCalls.push({ x: pt.x, y: pt.y, screen, sel: selected });
  const at = (x, y) => pt.x === x && pt.y === y;
  if (screen === 'board') {
    for (let n = 1; n <= 25; n++) {
      const c = cellCenter(n);
      if (at(c.x, c.y)) { selected = n; return; }
    }
    if (at(1022, 573)) {
      if (cells[selected].claimable) screen = 'claimDialog';
      else if (!cells[selected].achieved && !cells[selected].locked) {
        screen = selected === 2 ? 'guide1' : 'guideStop';
      }
    }
    return;
  }
  if (screen === 'claimDialog' && at(568, 550)) { screen = 'rewardDialog'; return; }
  if (screen === 'rewardDialog' && at(568, 463)) {
    cells[selected].claimable = false;
    screen = 'board';
    return;
  }
  if (screen === 'guide1' && at(620, 560)) { screen = 'guide2'; return; }
  if (screen === 'guide2' && at(285, 212)) { screen = 'achPopup'; return; }
  if (screen === 'achPopup' && at(657, 439)) {
    cells[2].achieved = true;
    cells[2].claimable = true;
    selected = 2;
    screen = 'board';
    return;
  }
  if (screen === 'guideStop' && at(51, 589)) { screen = 'board'; return; }
}

const sandbox = {
  __scProbe: {
    contexts: null,
    tools: {},
    getConsole: () => ({ log: () => {} }),
    evalConditions: () => false,
    run: () => Promise.resolve({ status: 'done' }),
    tap(pt) { handleTap(pt); return Promise.resolve({ changed: true }); },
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

assert.equal(typeof sandbox.__scProbe.tools.beginnerMission, 'function', 'tools.beginnerMission が登録されている');
assert.equal(sandbox.__scProbe.tools.beginnerMission.args.claim, 'bool[true]', 'args.claim は bool[true]');
assert.equal(sandbox.__scProbe.tools.beginnerMission.args.progress, 'bool[true]', 'args.progress は bool[true]');

const result = await sandbox.__scProbe.tools.beginnerMission({ args: {}, log: () => {} });

assert.deepEqual(result.claimed, [1, 2], 'セル 1 と達成したセル 2 を受け取る: ' + JSON.stringify(result));
assert.deepEqual(result.achieved, [2], 'セル 2 がガイダンスで達成: ' + JSON.stringify(result));
assert.deepEqual(
  result.stopped.map((s) => [s.mission, s.reason]),
  [[3, 'locked'], [4, 'no-guidance'], [25, 'no-button']],
  'セル 3 はロック、セル 4 はガイダンスなし、セル 25 はボタンなしで停止: ' + JSON.stringify(result.stopped));
assert.equal(result.error, undefined, 'エラーなし');
// 詳細ボタン (1022,573) を押したのは セル 1 受取 / セル 2 ジャンプ /
// セル 2 受取 / セル 4 ジャンプ の 4 回だけ (ロック中セル 3 では押していない)
assert.equal(
  tapCalls.filter((t) => t.screen === 'board' && t.x === 1022 && t.y === 573).length, 4,
  '詳細ボタンのタップは 4 回だけ: ' + JSON.stringify(tapCalls));

console.log('beginner-mission.test.mjs: ok');
