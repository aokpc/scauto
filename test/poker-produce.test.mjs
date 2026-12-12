// pokerProduce ツールのモックテスト。
// ビルド済み shinycolors-tools.user.js を読み、フェイク __scProbe で
// 自主練入口 → ショップ (心得2件購入) → レッスン入口 → ポーカー
// (ツーペア確定) → 結果 → ホーム の流れをシミュレートする。
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = readFileSync(new URL('../shinycolors-tools.user.js', import.meta.url), 'utf8');

let screen = 'shopEntry';
let owned = 2;
let exp = 1000;
let selectedItem = null;
let popup = null; // 'bought' | 'leaveConfirm'
const items = [
	{ x: 893, cost: 300, name: '二重のアンサンブル', effect: '確定した役にツーペアを含む場合、テクニック＋80' },
	{ x: 1003, cost: 200, name: 'ブレないテクニック', effect: 'テクニック＋60' },
];
// 手札: K K Q Q 8 7 6 5 (ツーペアが最良、スートは ID 末尾で決まる)
const handRanks = [13, 13, 12, 12, 8, 7, 6, 5];
const handSuits = ['03', '04', '03', '04', '05', '02', '05', '02'];
const handX = [229, 305, 381, 457, 533, 609, 685, 761];
const selectedCards = new Set();
const taps = [];

function snapshot() {
	const texts = [];
	const images = [];
	const buttons = [];
	const candidates = [];
	const T = (text, x, y) => texts.push({ text, center: { x, y } });
	const B = (name, x, y, id) => buttons.push({ name, id, center: { x, y }, via: ['tap', 'interactive'] });
	if (screen === 'home') return { scene: { path: '/home' }, texts, images, buttons, candidates };
	if (screen === 'shopEntry') {
		T('心得のラインナップ', 466, 199);
		B('goToShopButton', 554, 492);
		B('shopSkipButton', 364, 492);
	} else if (screen === 'shop') {
		T(owned + '/5', 495, 139);
		T(String(exp), 1071, 35);
		T('50', 1028, 605);
		B('leaveShopButton', 99, 588);
		B('shopReloadButton', 1028, 588);
		for (const it of items) {
			images.push({ file: 'poker_joker_card/110001.png', center: { x: it.x, y: 191 } });
			T(String(it.cost), it.x + 13, 216);
		}
		if (selectedItem) {
			T(selectedItem.name, 418, 543);
			T(selectedItem.effect, 555, 575);
			B('pokerShopPurchaseButton', selectedItem.x - 3, 231);
		} else {
			T('---', 376, 543);
			T('---', 380, 575);
		}
		if (popup === 'bought') {
			T('心得を習得しました', 568, 307);
			B(null, 568, 396, 'tex:poker_pop_close_button.png');
		}
		if (popup === 'leaveConfirm') {
			T('自主練を終了してよろしいですか？', 568, 307);
			B(null, 663, 396, 'tex:poker_pop_ok_button.png');
		}
	} else if (screen === 'lessonEntry') {
		B('pokerLessonStartButton', 462, 493);
		B('vocalButton', 316, 405);
		B('danceButton', 470, 406);
		B('visualButton', 623, 406);
	} else if (screen === 'poker') {
		T('レッスン', 81, 21);
		B('openButton', 498, 585);
		B('changeButton', 716, 585);
		T('5', 553, 587);
		T('0', 771, 587);
		handRanks.forEach((r, i) => {
			candidates.push({
				id: 'tex:100010' + handSuits[i] + '_' + String(r).padStart(2, '0') + '.png',
				center: { x: handX[i], y: selectedCards.has(i) ? 423 : 452 },
				via: ['tap', 'interactive'],
			});
		});
		candidates.push({ name: '響き合う星々', center: { x: 458, y: 58 } });
	} else if (screen === 'result') {
		T('結果', 91, 35);
		T('1,048', 361, 144);
		B(null, 1038, 593, 'tex:ok_button.png');
	}
	return { scene: { path: '/283StageProduce' }, texts, images, buttons, candidates };
}

const probe = {
	snapshot,
	tap: async (pt) => {
		taps.push([Math.round(pt.x), Math.round(pt.y)]);
		const at = (x, y) => Math.abs(pt.x - x) <= 30 && Math.abs(pt.y - y) <= 30;
		if (screen === 'shopEntry' && at(554, 492)) screen = 'shop';
		else if (screen === 'shop') {
			if (popup === 'bought' && at(568, 396)) popup = null;
			else if (popup === 'leaveConfirm' && at(663, 396)) { popup = null; screen = 'lessonEntry'; }
			else if (at(99, 588)) popup = 'leaveConfirm';
			else {
				const it = items.find((i) => at(i.x, 191));
				if (it) selectedItem = it;
				else if (selectedItem && at(selectedItem.x - 3, 231)) {
					owned++; exp -= selectedItem.cost; popup = 'bought'; selectedItem = null;
				}
			}
		} else if (screen === 'lessonEntry' && at(462, 493)) screen = 'poker';
		else if (screen === 'poker') {
			const ix = handX.findIndex((x) => at(x, 452) || at(x, 423));
			if (ix >= 0) { selectedCards.has(ix) ? selectedCards.delete(ix) : selectedCards.add(ix); }
			else if (at(498, 585)) screen = 'result';
		} else if (screen === 'result' && at(1038, 593)) screen = 'home';
	},
};

probe.tools = {};
const sandbox = {
	console,
	setTimeout: (fn) => { fn(); return 0; },
	clearTimeout,
	__scProbe: probe,
};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const tool = probe.tools.pokerProduce;
assert.ok(tool, 'pokerProduce が登録されている');

const result = await tool({ args: { mode: 1, maxMinutes: 5 }, log: (m) => console.log(m) });
console.log('result', result);
assert.equal(result.error, undefined);
assert.equal(result.stopped, 'produce-end:/home');
assert.equal(result.shops, 1);
assert.equal(result.lessons, 1);
assert.deepEqual(JSON.parse(JSON.stringify(result.bought)).sort(), ['ブレないテクニック', '二重のアンサンブル'].sort());
assert.deepEqual([...selectedCards].sort(), [0, 1, 2, 3], 'ツーペアの4枚を選択して確定');
console.log('poker-produce.test.mjs OK');
