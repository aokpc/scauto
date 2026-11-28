// sc-halo の haloState 状態判定テスト。
// フィクスチャは手動ランで取得した実スナップショット
// (~/workspace/browser-test/halo-capture/halo-*.json) から
// scene/texts/images/buttons だけを残したもの。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function loadHalo() {
	const src = fs.readFileSync(new URL('../shinycolors-halo.user.js', import.meta.url), 'utf8');
	const fakeDoc = {
		getElementById: () => null,
		createElement: () => ({ style: {}, addEventListener: () => {} }),
		addEventListener: () => {},
		body: null,
	};
	const sandbox = { setTimeout, clearTimeout, Promise, Date, Math, JSON, console: { log: () => {} } };
	sandbox.window = {
		__scProbe: { getConsole: () => console, snapshotWithTree: () => null, contexts: [], setContexts(c) { this.contexts = c; } },
		document: fakeDoc,
		addEventListener: () => {},
	};
	sandbox.document = fakeDoc;
	sandbox.globalThis = sandbox;
	vm.createContext(sandbox);
	vm.runInContext(src, sandbox);
	return sandbox.window.__scHalo;
}

const halo = loadHalo();
const fixture = (name) => JSON.parse(fs.readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url), 'utf8'));

test('halo-05: S1 ホーム (アドバイスは全て 0)', () => {
	const st = halo.haloState(fixture('halo-05-home'));
	assert.equal(st.screen, 'home');
	assert.equal(st.season, 1);
	assert.equal(st.weeksLeft, 4);
	assert.equal(st.camp, false);
	assert.equal(st.live, false);
	assert.deepEqual(JSON.parse(JSON.stringify(st.advice)), [0, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test('halo-06: S1 スケジュール (6施設 Lv1、合同練習なし、タブはロック)', () => {
	const st = halo.haloState(fixture('halo-06-schedule'));
	assert.equal(st.screen, 'schedule');
	assert.equal(st.season, 1);
	assert.equal(st.selectedSlot, 1);
	assert.equal(st.troubleRate, 0);
	assert.equal(st.facilities.length, 6);
	assert.equal(st.facilities[1].name, 'danceLesson');
	assert.equal(st.facilities[1].lv, 1);
	assert.equal(st.jointAvailable, false);
	assert.equal(st.auditionUnlocked, false);
});

test('halo-09: 勧誘画面', () => {
	const st = halo.haloState(fixture('halo-09-invite'));
	assert.equal(st.screen, 'invite');
});

test('halo-14: シーズン終了ダイアログは screen=null (btnOk で処理)', () => {
	const st = halo.haloState(fixture('halo-14-s1-end'));
	assert.equal(st.screen, null);
});

test('halo-16: S2 成長画面 (STEP と同型に読める)', () => {
	const st = halo.haloState(fixture('halo-16-s2-growth'));
	assert.equal(st.screen, 'growth');
	assert.deepEqual(JSON.parse(JSON.stringify(st.growth.pts)), [30, 78, 10, 0, 9]);
	assert.equal(st.growth.stats.dance, 120);
	assert.equal(st.growth.caps.dance, 500);
	// 最下段のメンタル行: コスト帯がステータスバーの現在値行と重なっても
	// ステータス値 (120/115) を拾わず、本来のコスト (集中力 10) だけを読む
	const me = st.growth.rows.find((r) => r.label === 'メンタル＋10');
	assert.deepEqual(JSON.parse(JSON.stringify(me.costs)), [null, null, null, 10, null]);
	const meCap = st.growth.rows.find((r) => r.label === 'メンタル上限＋10');
	assert.deepEqual(JSON.parse(JSON.stringify(meCap.costs)), [null, null, null, 10, null]);
	assert.equal(st.sp, 0);
});

test('halo-19: 合同練習パネル (中央=歌唱力、全カード shortage、効率相談は genre=null)', () => {
	const st = halo.haloState(fixture('halo-19-joint-practice'));
	assert.equal(st.screen, 'jointPractice');
	assert.equal(st.season, 2);
	assert.equal(st.jointCards.length, 3);
	const center = st.jointCards.find((c) => c.isCenter);
	assert.equal(center.genre, 1);
	assert.equal(center.name, '歌唱力強化練習');
	assert.ok(st.jointCards.every((c) => c.shortage));
	const soudan = st.jointCards.find((c) => c.name === 'ダンス効率相談');
	assert.ok(soudan);
	assert.equal(soudan.genre, null);
});

test('halo-24: 合宿ホーム', () => {
	const st = halo.haloState(fixture('halo-24-camp-home'));
	assert.equal(st.screen, 'home');
	assert.equal(st.camp, true);
	assert.equal(st.season, 2);
	assert.equal(st.weeksLeft, 2);
});

test('halo-41: 約束の履行週 (ダンスレッスンに promise マーカー)', () => {
	const st = halo.haloState(fixture('halo-41-promise-week'));
	assert.equal(st.screen, 'schedule');
	assert.equal(st.season, 3);
	assert.deepEqual(JSON.parse(JSON.stringify(st.promise)), { target: 'danceLesson', screen: 'schedule' });
	assert.equal(st.facilities.find((f) => f.slot === 2).promise, true);
	assert.equal(st.facilities.filter((f) => f.promise).length, 1);
});

test('halo-86/87: 約束の履行週 (ホームの icon_promise_l と S2 スケジュール)', () => {
	const home = halo.haloState(fixture('halo-86-promise-home'));
	assert.equal(home.screen, 'home');
	assert.equal(home.season, 2);
	// icon_promise_l は produceButton に重なる → レッスン約束
	assert.deepEqual(JSON.parse(JSON.stringify(home.promise)), { target: 'produceButton', screen: 'home' });
	const sch = halo.haloState(fixture('halo-87-promise-schedule-s2'));
	assert.equal(sch.screen, 'schedule');
	assert.equal(sch.season, 2);
	assert.deepEqual(JSON.parse(JSON.stringify(sch.promise)), { target: 'danceLesson', screen: 'schedule' });
	assert.equal(sch.facilities.find((f) => f.slot === 2).promise, true);
});

test('halo-88: オーディション一覧パネル (全行の成功率・ファン・pt)', () => {
	const st = halo.haloState(fixture('halo-88-audition-list'));
	assert.equal(st.screen, 'audition');
	assert.ok(Array.isArray(st.auditionList));
	const list = JSON.parse(JSON.stringify(st.auditionList));
	assert.equal(list.length, 9);
	assert.deepEqual(list.map((r) => r.successRate), [100, 100, 100, 100, 100, 100, 99, 40, 34]);
	assert.deepEqual(list.map((r) => r.fans), [2000, 2000, 2000, 2000, 6000, 8000, 10000, 14000, 14000]);
	assert.deepEqual(list.map((r) => r.genre), [1, 3, 2, 3, 1, 2, 2, 2, 1]);
	// Da 特化の最良行: 成功率90%以上で Da pt 最大 = banner 625 (pt 88 / 99%)
	const da = list.filter((r) => r.successRate >= 90).sort((a, b) => b.pts[1] - a.pts[1])[0];
	assert.equal(da.pts[1], 88);
	assert.ok(da.banner.endsWith('625.jpg'));
	assert.deepEqual(da.pts, [42, 88, 42, 42, 220]);
	assert.equal(list.filter((r) => r.selectCenter).length, 5); // 表示範囲は5行
});

test('halo-82〜85: チーム情報/編集画面と離脱ボタン', () => {
	const info = halo.haloState(fixture('halo-82-team-info'));
	assert.equal(info.screen, 'teamInfo');
	const edit = halo.haloState(fixture('halo-83-team-edit'));
	assert.equal(edit.screen, 'teamEdit');
	assert.equal(edit.removeBtnCenters.length, 4); // P アイドル以外の4人分
	const confirm = halo.haloState(fixture('halo-84-team-leave-confirm'));
	assert.equal(confirm.screen, 'teamEdit'); // 土台は編集画面のまま
	assert.equal(confirm.removeBtnCenters.length, 4);
	const after = halo.haloState(fixture('halo-85-team-edit-after'));
	assert.equal(after.screen, 'teamEdit');
	assert.equal(after.removeBtnCenters.length, 3); // 1人離脱した
});

test('halo-27: ファーストライブ週のホーム (btnGrowth が無くても home)', () => {
	const st = halo.haloState(fixture('halo-27-first-live'));
	assert.equal(st.screen, 'home');
	assert.equal(st.live, true);
	assert.equal(st.season, 2);
	assert.equal(st.weeksLeft, null);
});

test('halo-33: ライブ結果 (ファン数が読める)', () => {
	const st = halo.haloState(fixture('halo-33-live-result'));
	assert.equal(st.screen, 'result');
	assert.equal(st.fans, 5055);
});

test('halo-35: S3 オーディションタブ (中央候補の成功率 100%)', () => {
	const st = halo.haloState(fixture('halo-35-s3-audition-tab'));
	assert.equal(st.screen, 'audition');
	assert.equal(st.season, 3);
	assert.equal(st.audition.successRate, 100);
	assert.equal(st.audition.genre, 2);
});

test('halo-39: 約束コミュは screen=null (二択は tick 側で処理)', () => {
	const st = halo.haloState(fixture('halo-39-s3-promise'));
	assert.equal(st.screen, null);
});

test('halo-43: ファイナルライブ選択 (3行のジャンルと挑戦ボタン)', () => {
	const st = halo.haloState(fixture('halo-43-final-live-list'));
	assert.equal(st.screen, 'liveSelect');
	assert.equal(st.live, true);
	assert.equal(st.liveRows.length, 3);
	assert.deepEqual(JSON.parse(JSON.stringify(st.liveRows.map((r) => r.genre))), [1, 2, 3]);
	assert.equal(st.liveRows[0].selected, true);
	assert.deepEqual(JSON.parse(JSON.stringify(st.challengeCenter)), { x: 657, y: 567 });
});

test('halo-45: プロデュース評価画面は ending', () => {
	const st = halo.haloState(fixture('halo-45-ending'));
	assert.equal(st.screen, 'ending');
});

test('halo-48: フェスアイドルカード画面は screen=null (okButton で処理)', () => {
	const st = halo.haloState(fixture('halo-48-fes-idol'));
	assert.equal(st.screen, null);
});

test('haloState は空スナップでも例外を投げない', () => {
	const st = halo.haloState(null);
	assert.equal(st.screen, null);
	const st2 = halo.haloState({});
	assert.equal(st2.screen, null);
});

test('halo-49: ライブ挑戦確認ポップアップ (リスト無し) は liveConfirm', () => {
	const st = halo.haloState(fixture('halo-49-live-confirm'));
	assert.equal(st.screen, 'liveConfirm');
	assert.deepEqual(st.challengeCenter, { x: 657, y: 566 });
});

test('ライブ詳細ポップアップ (challenge 無し) は liveDetail', () => {
	const st = halo.haloState({
		scene: { path: '/produce' },
		images: [
			{ file: 'produce_header_sixth_base.png', center: { x: 568, y: 40 } },
			{ file: 'confirm_auto_concert_pop_base_sixth.png', center: { x: 568, y: 294 } },
		],
		texts: [],
		buttons: [
			{ name: 'produceButton', center: { x: 146, y: 522 }, texture: null },
			{ name: null, center: { x: 568, y: 566 }, texture: 'cancel_button.png@494,531,148x70' },
		],
	});
	assert.equal(st.screen, 'liveDetail');
	assert.deepEqual(st.cancelCenter, { x: 568, y: 566 });
});

test('halo-61: 招待画面の候補一覧 (5人、真乃は勧誘済み・選択中)', () => {
	const st = halo.haloState(fixture('halo-61-invite-w3'));
	assert.equal(st.screen, 'invite');
	assert.deepEqual(st.inviteCandidates.map((c) => c.chara), [1, 2, 3, 4, 5]);
	assert.deepEqual(st.inviteCandidates.map((c) => c.invited), [true, false, false, false, false]);
	assert.deepEqual(st.inviteCandidates.map((c) => c.selected), [true, false, false, false, false]);
});

test('halo-19: 合同練習の効率が読める (58%)', () => {
	const st = halo.haloState(fixture('halo-19-joint-practice'));
	assert.equal(st.jointEfficiency, 58);
});
