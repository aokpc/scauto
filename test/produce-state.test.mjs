// __scWing.produceState() の検証: 実スナップショット 4 枚で確認する。
// node --test test/produce-state.test.mjs
// スナップは test/fixtures/ のコピー (2026-11-16 取得・シーズン1週1) を使う。
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert';
import vm from 'node:vm';

const src = readFileSync(new URL('../shinycolors-wing.user.js', import.meta.url), 'utf8');

class El {
  constructor() { this.style = {}; this.children = []; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}
const sandbox = {
  __scProbe: {
    contexts: null,
    getConsole: () => ({ log: () => {} }),
    evalConditions: () => false,
    run: () => Promise.resolve({ status: 'done' }),
    tap: () => Promise.resolve({ changed: false }),
    snapshotWithTree() { return { images: [], texts: [], buttons: [] }; },
    snapshot() { return { images: [], texts: [], buttons: [] }; },
  },
  document: {
    body: new El(),
    createElement: () => new El(),
    addEventListener() {},
  },
  setInterval: () => 1,
  clearInterval() {},
  Date, console,
};
sandbox.window = sandbox;
sandbox.unsafeWindow = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

const produceState = sandbox.__scWing.produceState;
assert.equal(typeof produceState, 'function', '__scWing.produceState が公開されている');

function load(name) {
  return JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
}
const home = load('produce-home.json');
const schedule = load('produce-schedule.json');
const audition = load('produce-audition.json');
const audition2 = load('produce-audition2.json'); // banner4 が表示中だが未開放 (実機 2026-11-16)
const skill = load('produce-skillboard.json');

test('context: produce-schedule / produce-audition / produce-skillboard が登録されている', () => {
  const names = sandbox.__scProbe.contexts.map((c) => c.name);
  for (const n of ['produce-schedule', 'produce-audition', 'produce-skillboard']) {
    assert.ok(names.includes(n), n);
  }
});

test('home: シーズン・週・ランク・テンション・思い出・流行・ヘッダー・体力', () => {
  const s = produceState(home);
  assert.equal(s.season, 1);
  assert.equal(s.weeksLeft, 8);
  assert.equal(s.idolRank, 'e');
  assert.deepEqual(s.tension, { grade: 's', level: 3 });
  assert.equal(s.memoryLevel, 0);
  assert.equal(s.memoryNext, 1);
  assert.deepEqual(s.trend, ['da', 'vo', 'vi']);
  assert.equal(s.headerNumber, 999);
  assert.equal(s.fanQuota, 1000);
  assert.equal(s.fans, 1); // ホーム画面でもファン数が導ける (1000 − 999)
  assert.equal(s.fansToQuota, 999); // ノルマまでの残り
  assert.equal(s.stamina, undefined); // 体力ゲージは方針により読まない
  assert.equal(s.troubleRate, null); // ホーム画面にトラブル率表示は無い
  assert.equal(s.status, null);
  assert.deepEqual(s.screens, ['home']);
});

test('schedule: 現在値・トラブル率・施設6スロット・サポート・絆', () => {
  const s = produceState(schedule);
  assert.deepEqual(s.status, { vo: 50, da: 50, vi: 50, me: 50, sp: 0, fan: 1 });
  assert.equal(s.troubleRate, 0);
  assert.equal(s.facilities.length, 6);
  assert.deepEqual(s.facilities.map((f) => f.slot), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(s.facilities.map((f) => f.name),
    ['vocalLesson', 'danceLesson', 'visualLesson', 'radioWork', 'talkWork', 'magazineWork']);
  assert.deepEqual(s.facilities.map((f) => f.texture), [1, 2, 3, 4, 5, 6]);
  // テクスチャ番号とボタン名の突き合わせ (N=1↔vocalLesson, N=4↔radioWork)
  assert.deepEqual(s.facilities[0].supports, [{ id: 3, bond: 25 }]);
  assert.deepEqual(s.facilities[1].supports, [{ id: 6, bond: 25 }, { id: 24, bond: 25 }]);
  assert.deepEqual(s.facilities[2].supports, []);
  assert.deepEqual(s.facilities[3].supports, [{ id: 9, bond: 25 }, { id: 27, bond: 25 }]);
  assert.deepEqual(s.facilities[4].supports, []);
  assert.deepEqual(s.facilities[5].supports, []);
  assert.equal(s.noticeBalloon, true);
  assert.equal(s.detailBond, 25);
  // 増加量 (+2000 等のダミー) を現在値として拾っていないこと
  assert.ok(!Object.values(s.status).some((v) => v >= 1000));
});

test('audition: 4件全件・表示中は1件・流行は trend_icon 順', () => {
  const s = produceState(audition);
  assert.equal(s.auditions.length, 4);
  assert.deepEqual(s.auditions.map((a) => a.banner), [1, 2, 3, 4]);
  assert.deepEqual(s.auditions.map((a) => a.level), [1, 2, 3, 5]);
  assert.deepEqual(s.auditions.map((a) => a.condition), [
    'アイドルランクF以上', 'アイドルランクF以上', 'アイドルランクF以上', 'アイドルランクE以上',
  ]);
  assert.ok(s.auditions.every((a) => a.recommended === null));
  assert.deepEqual(s.auditions.map((a) => a.visible), [true, false, false, false]);
  // banner 004 は未開放 (audition_content_base_mask + rule_dialog 付き)
  assert.deepEqual(s.auditions.map((a) => a.locked), [false, false, false, true]);
  assert.deepEqual(s.trend, ['da', 'vo', 'vi']);
  // オーディション画面でもステータスパネルは読める (y が違っても icon アンカーで拾う)
  // カルーセルの推奨パラメータ欄の同名アイコンに惑わされないこと
  assert.deepEqual(s.status, { vo: 50, da: 50, vi: 50, me: 50, sp: 0, fan: 1 });
  assert.equal(s.troubleRate, null); // オーディションタブにトラブル率表示は無い
});

test('audition2: 表示中の banner4 も未開放として読める', () => {
  const s = produceState(audition2);
  assert.equal(s.auditions.length, 4);
  const byBanner = Object.fromEntries(s.auditions.map((a) => [a.banner, a]));
  assert.equal(byBanner[4].visible, true);
  assert.equal(byBanner[4].locked, true); // 表示中でも未開放は未開放
  assert.deepEqual([1, 2, 3].map((n) => byBanner[n].locked), [false, false, false]);
});

test('skill: SP・パネル60枚・種別・コスト・金・ロック', () => {
  const s = produceState(skill);
  assert.equal(s.skillBoard.sp, 0);
  assert.equal(s.skillBoard.panels.length, 60);
  assert.ok(s.skillBoard.panels.every((p) => p.icon && p.cost !== null && p.type));
  assert.ok(s.skillBoard.panels.every((p) => [20, 30, 40, 50].includes(p.cost)));
  const count = (f) => s.skillBoard.panels.filter(f).length;
  assert.equal(count((p) => p.gold), 12);
  assert.equal(count((p) => p.locked), 28);
  assert.equal(count((p) => p.white), 6);
  assert.equal(count((p) => p.type === 'live') + count((p) => p.type === 'passive') + count((p) => p.type === 'limit'), 60);
  const onScreen = count((p) => p.onScreen);
  assert.ok(onScreen > 0 && onScreen < 60, '画面外パネルがあること (onScreen=' + onScreen + ')');
  // 金パネルはこの時点では全てロック (base_gold 12 = lock_gold 12)
  assert.ok(s.skillBoard.panels.filter((p) => p.gold).every((p) => p.locked));
});

test('merge: 4画面を渡すと全文が埋まる', () => {
  const s = produceState([home, schedule, audition, skill]);
  assert.equal(s.season, 1);
  assert.deepEqual(s.status, { vo: 50, da: 50, vi: 50, me: 50, sp: 0, fan: 1 });
  assert.equal(s.facilities.length, 6);
  assert.equal(s.auditions.length, 4);
  assert.equal(s.skillBoard.panels.length, 60);
  assert.deepEqual(s.screens, ['home', 'schedule', 'audition', 'skill']);
  assert.ok(s.warnings.length >= 1); // 未確定の注意書きが残っていること (約束マーカー)
  // ヘッダーからのファン導出とパネルの fan が一致すること
  assert.equal(s.fans, s.status.fan);
});

test('finals: 決勝タグ付きホームで finals が読める', () => {
  const finalHome = JSON.parse(readFileSync(new URL('./fixtures/produce-audition-final.json', import.meta.url), 'utf8'));
  assert.equal(produceState(finalHome).finals, 'final');
  assert.equal(produceState(home).finals, null, '通常ホームでは null');
  const semi = JSON.parse(JSON.stringify(finalHome));
  semi.images.forEach((im) => {
    im.file = im.file.replace('tag_final', 'tag_semi_final').replace('text_final', 'text_semi_final');
  });
  assert.equal(produceState(semi).finals, 'semifinal');
  const realSemi = JSON.parse(readFileSync(new URL('./fixtures/produce-home-semifinal.json', import.meta.url), 'utf8'));
  assert.equal(produceState(realSemi).finals, 'semifinal', '実物の準決勝ホームでも semifinal');
  const mixed = JSON.parse(JSON.stringify(finalHome));
  mixed.images.forEach((im) => {
    im.file = im.file.replace('text_final', 'text_semi_final'); // タグは final のまま
  });
  assert.equal(produceState(mixed).finals, 'semifinal', 'ラベル (text) をタグより優先する');
});

test('promise: ホーム/スケジュールのマーカーから履行対象が読める', () => {
  const rest = JSON.parse(readFileSync(new URL('./fixtures/produce-home-promise-rest.json', import.meta.url), 'utf8'));
  assert.deepEqual(produceState(rest).promise, { target: 'btnRest', screen: 'home' });
  const lesson = JSON.parse(readFileSync(new URL('./fixtures/produce-home-promise-lesson.json', import.meta.url), 'utf8'));
  assert.deepEqual(produceState(lesson).promise, { target: 'produceButton', screen: 'home' });
  const schedP = JSON.parse(readFileSync(new URL('./fixtures/produce-schedule-promise.json', import.meta.url), 'utf8'));
  const ss = produceState(schedP);
  assert.deepEqual(ss.promise, { target: 'danceLesson', screen: 'schedule' });
  assert.equal(ss.facilities.find((f) => f.name === 'danceLesson').promise, true);
  assert.equal(ss.facilities.filter((f) => f.promise).length, 1, '対象は1施設だけ');
  assert.equal(produceState(home).promise, null, '通常ホームでは null');
  assert.equal(produceState(schedule).promise, null, '通常スケジュールでは null');
  // マージ: スケジュール側 (施設単位) がホーム側 (ボタン単位) より優先
  assert.deepEqual(produceState([lesson, schedP]).promise, { target: 'danceLesson', screen: 'schedule' });
});

test('skillboard4 (実スナップ): パネルの状態と ID (チェーン番号/連番)', () => {
  const s = produceState(load('produce-skillboard4.json'));
  assert.equal(s.skillBoard.sp, 211);
  assert.equal(s.skillBoard.panels.length, 60);
  const states = { acquired: 0, ready: 0, blocked: 0 };
  for (const p of s.skillBoard.panels) states[p.state]++;
  assert.deepEqual(states, { acquired: 1, ready: 7, blocked: 52 });
  const root = s.skillBoard.panels.find((p) => p.id === 'g0:0');
  assert.ok(root, 'g0:0 が存在する');
  assert.equal(root.group, 0);
  assert.equal(root.index, 0);
  assert.equal(root.state, 'acquired'); // オーバーレイなし = 取得済み
  assert.deepEqual([Math.round(root.center.x), Math.round(root.center.y)], [641, 194]);
  // 全パネルに一意な ID が付く
  assert.equal(new Set(s.skillBoard.panels.map((p) => p.id)).size, 60);
});

test('robustness: 空・null のスナップショットでも例外を投げない', () => {
  assert.doesNotThrow(() => produceState({}));
  assert.doesNotThrow(() => produceState(null));
  assert.doesNotThrow(() => produceState([]));
  assert.doesNotThrow(() => produceState());
  const s = produceState({});
  assert.equal(s.season, null);
  assert.deepEqual(s.facilities, []);
  assert.deepEqual(s.auditions, []);
  assert.equal(s.skillBoard, null);
});
