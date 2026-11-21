// shinycolors-tools.user.js の claimAllTool (__scProbe.tools.claimAll /
// claimAllTool) のモック検証。本体は scripts/claimAllTool.js で、
// tool/build-tools.mjs が生成した userscript を読み込む。
// 画面遷移を座標タップで駆動するステートマシンで再現する。
//   - プレゼント: btnReceive がある間だけ btnAllReceive → ダイアログを閉じる
//   - ミッション: daily は一括、normal は一括ボタン無しで行ボタンをタップ
//   - weekly は receive_button.png の画像だけ (行の地) では受け取らない
//   - fes タブ (90,262) は仕様上受け取れないので開かない
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../shinycolors-tools.user.js', import.meta.url), 'utf8');

class El {
  constructor() { this.style = {}; this.children = []; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}

const B = (name, x, y, extra) => Object.assign({ name, id: name, center: { x, y }, labels: [] }, extra);
const backBtn = B(null, 51, 589, { id: 'tex:back_button.png', texture: 'back_button.png@0,0,70x70' });
const okBtn = B(null, 657, 425, { id: 'tex:ok_button.png' });

const SCREENS = {
  home: { buttons: [B('presentButton', 57, 161), B('missionButton', 57, 374)], images: [] },
  present1: { buttons: [B('btnAllReceive', 1046, 589), B('btnReceive', 999, 154), backBtn], images: [] },
  present2: { buttons: [B('btnAllReceive', 1046, 589), backBtn], images: [] },
  missionTips: { buttons: [B('forwardButton', 740, 535), B('closeButton', 569, 535), B('allReceiveButton', 1046, 589), backBtn], images: [] },
  missionDaily1: { buttons: [B('allReceiveButton', 1046, 589), B(null, 1000, 254, { id: 'tex:receive_button.png' }), backBtn], images: [] },
  missionDaily2: { buttons: [B('allReceiveButton', 1046, 589), backBtn], images: [] },
  missionWeekly: { buttons: [B('allReceiveButton', 1046, 589), backBtn], images: [{ file: 'receive_button.png', center: { x: 1000, y: 254 } }] },
  missionNormal1: { buttons: [B(null, 1000, 254, { id: 'tex:receive_button.png' }), backBtn], images: [] },
  missionNormal2: { buttons: [backBtn], images: [] },
  missionEmpty: { buttons: [backBtn], images: [] },
  dialog: { buttons: [okBtn], images: [] },
};

let screen = 'home';
let dialogReturn = 'home';
const tapCalls = [];

function handleTap(pt) {
  tapCalls.push(pt);
  const at = (x, y) => pt.x === x && pt.y === y;
  if (screen === 'home' && at(57, 161)) screen = 'present1';
  else if (screen === 'present1' && at(1046, 589)) { screen = 'dialog'; dialogReturn = 'present2'; }
  else if (screen === 'dialog' && at(657, 425)) screen = dialogReturn;
  else if ((screen === 'present2' || screen.startsWith('mission')) && at(51, 589)) screen = 'home';
  else if (screen === 'home' && at(57, 374)) screen = 'missionTips';
  else if (screen === 'missionTips' && at(569, 535)) screen = 'missionDaily2';
  else if (screen === 'missionDaily1' && at(1046, 589)) { screen = 'dialog'; dialogReturn = 'missionDaily2'; }
  else if (screen === 'missionNormal1' && at(1000, 254)) { screen = 'dialog'; dialogReturn = 'missionNormal2'; }
  else if (pt.x === 90) {
    if (pt.y === 110) screen = (screen === 'missionDaily2' || screen === 'missionTips') ? 'missionDaily1' : screen;
    else if (pt.y === 186) screen = 'missionWeekly';
    else if (pt.y === 338) screen = 'missionNormal1';
    else if (pt.y === 414 || pt.y === 490) screen = 'missionEmpty';
  }
  // daily タブは tips を閉じた直後にもう一度開かれる想定: missionDaily2 -> (90,110) で
  // claimable な missionDaily1 にする (上の分岐で処理)。それ以外の未知タップは無視。
  if (screen === 'missionDaily2' && pt.x === 90 && pt.y === 110) screen = 'missionDaily1';
}

const sandbox = {
  __scProbe: {
    contexts: null,
    tools: {},
    getConsole: () => ({ log: () => {} }),
    evalConditions: () => false,
    run: () => Promise.resolve({ status: 'done' }),
    tap(pt) { handleTap(pt); return Promise.resolve({ changed: true }); },
    snapshot() { return SCREENS[screen]; },
    snapshotWithTree() { return SCREENS[screen]; },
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

assert.equal(typeof sandbox.__scProbe.tools.claimAllTool, 'function', 'tools.claimAllTool が登録されている');
assert.equal(sandbox.__scProbe.tools.claimAll, sandbox.__scProbe.tools.claimAllTool,
  'tools.claimAll は claimAllTool の別名');
const result = await sandbox.__scProbe.tools.claimAll({ log: () => {} });

assert.equal(result.presents, 1, 'プレゼントは 1 バッチ受け取る');
assert.deepEqual(result.missions, { daily: 1, weekly: 0, normal: 1, special: 0, event: 0 },
  'ミッション: daily/normal 各1、weekly は画像だけなので 0、fes は対象外');
assert.ok(!tapCalls.some((p) => p.x === 90 && p.y === 262), 'fes タブ (90,262) は開かない');
assert.equal(screen, 'home', '最後はホームに戻る');
console.log('ok: claimAll (presents / missions / fes スキップ / ホーム復帰)');
console.log('CLAIM-ALL TESTS PASSED');
