/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-step.d.ts" />
/// <reference path="../sc-tools.d.ts" />
/**
 * S.T.E.P.編のプロデュースを開始し、sc-step を起動する。
 * ユニット番号 (1=Da特化 / 2=Vo特化 / 3=Vi特化) から特化属性を決める。
 * 既に STEP のプロデュースが進行中なら、そのまま sc-step を起動する。
 * @param {ScToolContext} ctx
 */
async function startStep(ctx) {
	const args = (ctx && ctx.args) || {};
	const log = (ctx && ctx.log) || (() => {});
	const step = (typeof __scStep !== 'undefined') ? __scStep : undefined;
	if (!step) return { err: '__scStep がありません' };
	if (!args.start) { step.stop(); return { stop: 'start=false' }; }

	const unitMode = { 1: 2, 2: 1, 3: 3 }; // ユニット1=Da / 2=Vo / 3=Vi
	const vovida3 = ['vocal', 'dance', 'visual'];
	let mode = unitMode[args.unit] || 2;
	if (args.produce_mode && vovida3.includes(args.produce_mode)) mode = vovida3.indexOf(args.produce_mode) + 1;
	step.config.mode = /** @type {1|2|3} */ (mode);

	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const snap = () => __scProbe.snapshotWithTree();
	const texts = () => (snap().texts || []).map((t) => t.text);
	const hasBtn = (name) => (snap().buttons || []).some((b) => b && b.name === name);
	const hasImg = (file) => (snap().images || []).some((i) => i && i.file === file);
	const tapBtn = async (name) => { await __scProbe.tap(name); };
	const tapAt = async (x, y) => { await __scProbe.tap({ x, y }); };
	async function waitFor(fn, timeoutMs, label) {
		const until = Date.now() + timeoutMs;
		while (Date.now() < until) {
			if (fn()) return true;
			await sleep(1000);
		}
		log('startStep: timeout ' + label);
		return false;
	}
	// リストを上にスワイプする (canvas へポインタイベントを送る)
	function swipeList() {
		const c = document.querySelector('canvas');
		if (!c) return;
		const r = c.getBoundingClientRect();
		const X = (lx) => r.left + (lx / 1136) * r.width;
		const Y = (ly) => r.top + (ly / 640) * r.height;
		const opts = (x, y) => ({ pointerId: 1, clientX: x, clientY: y, bubbles: true, isPrimary: true, pointerType: 'touch', buttons: 1 });
		c.dispatchEvent(new PointerEvent('pointerdown', opts(X(800), Y(450))));
		let i = 0;
		const iv = setInterval(() => {
			i++;
			c.dispatchEvent(new PointerEvent('pointermove', opts(X(800), Y(450 - (200 * i) / 8))));
			if (i >= 8) {
				clearInterval(iv);
				c.dispatchEvent(new PointerEvent('pointerup', opts(X(800), Y(250))));
			}
		}, 60);
	}

	// 既に STEP プロデュース中なら そのまま起動
	if (location.pathname === '/produce' && step.stepState().season != null) {
		log('startStep: 進行中の STEP プロデュースに接続 (mode=' + mode + ')');
		step.start();
		return step.status();
	}

	// ホームからプロデュースへ
	if (location.pathname !== '/produceReady') {
		if (location.pathname !== '/home') location.assign('https://shinycolors.enza.fun/home');
		await waitFor(() => hasBtn('produceButton'), 30000, 'home');
		const close = (snap().buttons || []).find((b) => b && b.name === 'closeButton');
		if (close && close.center) await tapAt(close.center.x, close.center.y);
		await sleep(500);
		await tapBtn('produceButton');
		await sleep(3000);
		// 再開ダイアログ (別のプロデュースが進行中)
		if (texts().some((t) => t.includes('プロデュース再開'))) {
			await tapAt(726, 561); // 再開する
			await waitFor(() => location.pathname === '/produce' && step.stepState().season != null, 30000, 'resume');
			if (location.pathname === '/produce' && step.stepState().season != null) {
				log('startStep: STEP プロデュースを再開 (mode=' + mode + ')');
				step.start();
				return step.status();
			}
			return { err: '別のプロデュースが進行中です' };
		}
	}

	// --- プロデュース選択: 特化タブ + S.T.E.P.編 ---
	await waitFor(() => hasBtn('decisionButton'), 30000, 'produceReady');
	if (!hasImg('produce_kind_tab_training_on.png')) {
		await tapBtn('produceKindTabTraining');
		await sleep(1500);
	}
	for (let i = 0; i < 4 && !texts().includes('S.T.E.P.編'); i++) {
		swipeList();
		await sleep(1500);
	}
	if (!texts().includes('S.T.E.P.編')) return { err: 'S.T.E.P.編 が見つかりません' };
	await tapBtn('decisionButton');
	log('startStep: S.T.E.P.編を選択');

	// --- ユニット編成: デッキ (ユニット) を選ぶ ---
	await waitFor(() => hasBtn('deck1'), 30000, 'unit');
	if (hasBtn('closeButton')) { try { await tapBtn('closeButton'); } catch (e) { /* noop */ } await sleep(800); }
	await tapBtn('deck' + (args.unit || 1));
	await sleep(1500);
	await tapBtn('decisionButton');
	// デッキ切替直後は decisionButton のタップが取りこぼされることがある (2026-11-23 実測)。
	// ブック画面に進んでいなければ最大3回まで押し直す。進んでいれば押し直さない。
	for (let retry = 0; retry < 3 && !hasBtn('deckEditAutoSelectButton'); retry++) {
		await sleep(1500);
		if (hasBtn('deckEditAutoSelectButton')) break;
		log('startStep: ブック画面に進んでいないため decisionButton を押し直す (' + (retry + 1) + '回目)');
		await tapBtn('decisionButton');
	}
	log('startStep: ユニット' + (args.unit || 1) + ' を選択');

	// --- ノウハウブック: おまかせ編成 ---
	await waitFor(() => hasBtn('deckEditAutoSelectButton'), 30000, 'books');
	await tapBtn('deckEditAutoSelectButton');
	await sleep(1500);
	await tapBtn('decisionButton');
	log('startStep: ノウハウブックをおまかせで選択');

	// --- アイテム選択: 何も持たずに開始 ---
	await waitFor(() => hasBtn('stamina1TimesButton'), 30000, 'items');
	if (texts().some((t) => t.includes('プロデュースアイテムについて'))) {
		await tapAt(568, 557); // チュートリアルを閉じる
		await sleep(1000);
	}
	await tapBtn('decisionButton');
	await sleep(2000);
	await tapAt(654, 435); // プロデュース開始 (確認ダイアログ)
	log('startStep: プロデュース開始');

	// --- プロデュース画面へ ---
	const ok = await waitFor(() => location.pathname === '/produce' && hasBtn('btnGrowth'), 60000, 'produce');
	if (!ok) return { err: 'プロデュース画面に到達できませんでした' };
	step.start();
	return step.status();
}
startStep.args = {
	start: 'bool[true]',
	unit: 'number[1,slider,1,1,3]',
	produce_mode: 'string[dance,select,vocal,dance,visual]',
};
