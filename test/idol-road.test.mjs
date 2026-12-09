// idolRoad ツールのモックテスト。
// ビルド済み shinycolors-tools.user.js を読み、フェイク __scProbe で
// アイドルロード画面 (肖像列は全アイドルの 1 本のスクロールビュー、
// 報酬/特訓数増加ダイアログあり) をシミュレートする。
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = readFileSync(new URL('../shinycolors-tools.user.js', import.meta.url), 'utf8');

const allIdols = [
  { id: '1020010010', badge: 2 },
  { id: '1020020010', badge: 1 },
  { id: '1020050010', badge: 2 },
  { id: '1020060010', badge: 1 },
  { id: '1020070010', badge: 3 },
];
let scrollY = 0;
let selected = '1020010010';
let dialog = null; // 'reward' | 'milestone'
let stepCount = 0;
const fwdTaps = [];

function curIdol() { return allIdols.find((i) => i.id === selected); }
function idolY(ix) { return 236.2 + ix * 105 - scrollY; }

function snapshot() {
  const texts = [{ text: 'アイドルロード', center: { x: 123, y: 35 } }];
  const images = [
    { file: 'images/content/unit/logo/001.png', center: { x: 91, y: 320 } },
    { file: 'images/content/unit/logo/002.png', center: { x: 91, y: 436 } },
  ];
  const buttons = [];
  const candidates = [];
  allIdols.forEach((ido, ix) => {
    const cy = idolY(ix);
    if (cy < 60 || cy > 630) return;
    // 選択中の肖像は candidates に出る (実機の挙動)
    const dst = ido.id === selected ? candidates : buttons;
    dst.push({ id: 'tex:images/content/idols/icon/hash_' + ido.id + '.png', center: { x: 258, y: cy }, via: ['tap', 'interactive'] });
    if (ido.badge > 0) texts.push({ text: String(ido.badge), center: { x: 296, y: cy - 35.7 } });
  });
  const sel = curIdol();
  buttons.push({ id: 'tex:road_forward_button.png', center: { x: 1045, y: 590 }, via: sel.badge > 0 ? ['tap', 'interactive'] : ['tap'] });
  if (sel.badge > 0) texts.push({ text: String(sel.badge), center: { x: 1100, y: 540 } });
  if (dialog === 'reward') {
    texts.push({ text: 'アイドルロード進行報酬', center: { x: 496, y: 139 } });
    buttons.push({ id: 'tex:ok_button.png', center: { x: 568, y: 475 }, via: ['tap', 'interactive'] });
  }
  if (dialog === 'milestone') {
    texts.push({ text: '特訓数増加', center: { x: 424, y: 204 } });
    buttons.push({ id: 'tex:close_button.png', center: { x: 568, y: 409 }, via: ['tap', 'interactive'] });
  }
  return { scene: { path: '/idolRoad' }, texts, images, buttons, candidates };
}

const probe = {
  snapshot,
  tap: async (pt) => {
    const at = (x, y) => Math.abs(pt.x - x) <= 6 && Math.abs(pt.y - y) <= 6;
    if (dialog === 'reward' && at(568, 475)) { dialog = null; return; }
    if (dialog === 'milestone' && at(568, 409)) { dialog = null; return; }
    if (dialog) return;
    if (at(1045, 590)) {
      const ido = curIdol();
      fwdTaps.push({ id: ido.id, badge: ido.badge });
      if (ido.badge > 0) {
        ido.badge--; stepCount++;
        dialog = stepCount % 3 === 0 ? 'milestone' : 'reward';
      }
      return;
    }
    if (Math.abs(pt.x - 258) <= 10) {
      const ix = allIdols.findIndex((ido, i) => Math.abs(idolY(i) - pt.y) <= 10);
      if (ix >= 0) selected = allIdols[ix].id;
    }
  },
  swipe: async (from, to) => {
    if (Math.abs(from.x - 258) <= 10) {
      scrollY = Math.max(0, Math.min(320, scrollY + (from.y - to.y)));
    }
  },
  run: async () => ({ status: 'ok' }),
  tools: {},
};

const sandbox = {
  console: { log: () => {} },
  setTimeout: (fn) => { fn(); return 0; },
  __scProbe: probe,
};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

assert.equal(typeof probe.tools.idolRoad, 'function', 'idolRoad ツールが登録されている');

const result = await probe.tools.idolRoad({ args: {}, log: () => {} });
assert.deepEqual(JSON.parse(JSON.stringify(result.advanced)), { '1020010010': 2, '1020020010': 1, '1020050010': 2, '1020060010': 1, '1020070010': 3 }, '全アイドルを進め切る: ' + JSON.stringify(result));
assert.equal(result.total, 9, '合計 9 段');
assert.equal(result.error, undefined, 'エラーなし');
// 進むは残数があるときだけ押している
assert.ok(fwdTaps.every((t) => t.badge > 0), '残数 0 で進むを押していない: ' + JSON.stringify(fwdTaps));
assert.ok(allIdols.every((i) => i.badge === 0), '全アイドルのバッジが 0');

console.log('idol-road.test.mjs: ok');
