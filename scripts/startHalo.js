/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-tools.d.ts" />
/// <reference path="../sc-halo.d.ts" />

/**
 * say "Halo"編のプロデュースを開始し、sc-halo を起動する。
 * - 既に Halo が進行中 (season が読める) なら mode を設定して sc-halo を開始する
 * - 途中で止まったら、ホームからプロデュース再開ダイアログ経由で再開する
 * - 新規開始は /produceReady で say "Halo"編が選択済みな前提で進める:
 *   ユニット編成 (deck タブをタップしてから決定) → ノウハウブック 1冊
 *   (おまかせ) → アイテム (初回チュートリアルは閉じる) → 確認 (657,443)
 * @param {ScToolCtx} ctx
 * @returns {Promise<unknown>}
 */
async function startHalo(ctx) {
	const probe = __scProbe;
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const texts = () => (probe.snapshot().texts || []).map((t) => t.text);
	const hasBtn = (name) => probe.snapshot().buttons.some((b) => b && b.name === name);
	const tapBtn = (name) => probe.tap(name);
	const waitFor = async (pred, timeoutMs, label) => {
		const t0 = Date.now();
		while (Date.now() - t0 < timeoutMs) {
			if (pred()) return true;
			await sleep(500);
		}
		throw new Error('timeout: ' + label);
	};
	const haloState = () => (__scHalo ? __scHalo.haloState() : null);
	// 開始・再開直後はコミュが画面を塞いでシーズンが読めないことがある
	// (2026-11-24 実測: 開始待ちがタイムアウトした)。sc-auto を先に起動して
	// コミュを送らせてから待つ
	const ensureAutoForCommu = () => {
		const auto = (typeof __scAuto !== 'undefined') ? __scAuto : undefined;
		if (!auto) return;
		auto.config.maxMinutes = Math.max(auto.config.maxMinutes || 0, 240);
		const ast = auto.status ? auto.status() : null;
		if (!ast || !ast.running) auto.start();
	};

	// 起動/停止
	if (!ctx.args.start) {
		if (__scHalo) __scHalo.stop('startHalo');
		return { stopped: true };
	}
	const unitMode = { 1: 2, 2: 1, 3: 3 };
	const modeByName = { vocal: 1, dance: 2, visual: 3 };
	let mode = unitMode[Number(ctx.args.unit) || 1] || 2;
	if (ctx.args.produce_mode && modeByName[ctx.args.produce_mode]) mode = modeByName[ctx.args.produce_mode];
	const unit = Number(ctx.args.unit) || 1;
	const spec2000 = !!(ctx.args && ctx.args.spec2000);
	const sogoTarget = Number(ctx.args && ctx.args.sogoTarget) || 3;

	// 既に Halo 進行中なら、そのまま sc-halo を開始する
	const st0 = haloState();
	if (probe.snapshot().scene.path === '/produce' && st0 && st0.season != null) {
		__scHalo.start({ mode, spec2000, sogoTarget });
		ctx.log('Halo 進行中 (シーズン' + st0.season + ' 残り' + st0.weeksLeft + '週) → sc-halo 開始 (mode=' + mode + ')');
		return __scHalo.status();
	}

	// ホームへ
	if (probe.snapshot().scene.path !== '/home') location.assign('https://shinycolors.enza.fun/home');
	await waitFor(() => hasBtn('produceButton'), 30000, 'ホームのプロデュースボタン');
	// ポップアップが開いていたら閉じる
	if (hasBtn('closeButton')) { await tapBtn('closeButton'); await sleep(800); }
	await tapBtn('produceButton');
	await sleep(3000);

	// 再開ダイアログが出たら再開する (進行中の Halo がある場合)
	if (texts().some((t) => t.indexOf('プロデュース再開') >= 0)) {
		await probe.tap({ x: 726, y: 561 });
		ensureAutoForCommu();
		await waitFor(() => {
			const st = haloState();
			return probe.snapshot().scene.path === '/produce' && st && st.season != null;
		}, 30000, '再開後の Halo 画面');
		__scHalo.start({ mode, spec2000, sogoTarget });
		ctx.log('プロデュースを再開 → sc-halo 開始 (mode=' + mode + ')');
		return __scHalo.status();
	}
	// 進行中の別プロデュースが /produce にある場合は Halo ではないので止める
	if (probe.snapshot().scene.path === '/produce') {
		return { err: '別のプロデュースが進行中です' };
	}

	// 新規開始: /produceReady で say "Halo"編が選択済みな前提
	await waitFor(() => probe.snapshot().scene.path === '/produceReady' && hasBtn('decisionButton'), 30000, 'プロデュース選択画面');
	if (!texts().some((t) => t.indexOf('say "Halo"編') >= 0)) {
		return { err: 'say "Halo"編が選択されていません' };
	}
	await tapBtn('decisionButton');
	await sleep(1500);

	// ユニット編成: deck タブをタップしないと決定ボタンが進まない
	await waitFor(() => hasBtn('deck1'), 30000, 'ユニット編成画面');
	if (hasBtn('closeButton')) { await tapBtn('closeButton'); await sleep(800); } // 編成説明モーダルがあれば閉じる
	await tapBtn('deck' + unit);
	await sleep(1500);
	await tapBtn('decisionButton');
	// デッキ選択後にブック画面へ進まないことがあるため、ブック画面の
	// おまかせボタンが出るまで決定ボタンを押し直す (最大3回、sc-step と同じ対策)
	for (let retry = 0; retry < 3 && !hasBtn('deckEditAutoSelectButton'); retry++) {
		await sleep(1500);
		if (hasBtn('deckEditAutoSelectButton')) break;
		ctx.log('デッキ→ブック遷移待ち: 決定ボタンを押し直す (' + (retry + 1) + '/3)');
		await tapBtn('decisionButton');
	}
	await sleep(1500);

	// ノウハウブック選択 (Halo は 1冊だけ): おまかせで選ぶ
	await waitFor(() => hasBtn('deckEditAutoSelectButton'), 30000, 'ノウハウブック選択画面');
	await tapBtn('deckEditAutoSelectButton');
	await sleep(1500);
	await tapBtn('decisionButton');
	await sleep(1500);

	// アイテム選択: 初回は 3ページのチュートリアルモーダル
	// (forwardButton ×2 → closeButton) が決定ボタンを塞ぐので先に閉じる
	await waitFor(() => hasBtn('stamina1TimesButton'), 30000, 'アイテム選択画面');
	for (let i = 0; i < 4 && hasBtn('forwardButton'); i++) { await tapBtn('forwardButton'); await sleep(800); }
	if (hasBtn('closeButton')) { await tapBtn('closeButton'); await sleep(800); }
	await tapBtn('decisionButton');
	await sleep(2000);
	await probe.tap({ x: 657, y: 443 }); // 確認ダイアログの「プロデュース開始」

	ensureAutoForCommu(); // オープニングコミュを sc-auto に送らせてから待つ
	await waitFor(() => {
		const st = haloState();
		return probe.snapshot().scene.path === '/produce' && st && st.season != null;
	}, 120000, 'プロデュース開始');
	__scHalo.start({ mode, spec2000, sogoTarget });
	ctx.log('Halo 開始 → sc-halo 開始 (mode=' + mode + ', unit=' + unit + (spec2000 ? ', spec2000' : '') + ')');
	return __scHalo.status();
}

startHalo.args = {
	start: 'bool[true]',
	unit: 'number[1,slider,1,1,3]',
	produce_mode: 'string[dance,select,vocal,dance,visual]',
	spec2000: 'bool[false]',
	sogoTarget: 'number[3,slider,1,2,4]',
};
