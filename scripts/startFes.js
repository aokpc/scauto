/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-fes.d.ts" />
/// <reference path="../sc-tools.d.ts" />
/**
 * グレードフェスの自動周回 (sc-fes) を起動する。
 * /fesTop にいなければ移動し、画面が開いてから sc-fes を開始する。
 * 対戦と結果画面送りは sc-fes が起動する sc-auto / sc-battle が担当する。
 * @param {ScToolContext} ctx
 */
async function startFes(ctx) {
	const args = (ctx && ctx.args) || {};
	const fes = (typeof __scFes !== 'undefined') ? __scFes : undefined;
	if (!fes) return { err: '__scFes がありません' };
	if (!args.start) { fes.stop(); return { stop: 'start=false' }; }

	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const snap = () => __scProbe.snapshotWithTree();
	async function waitFor(fn, timeoutMs, label) {
		const t0 = Date.now();
		while (Date.now() - t0 < timeoutMs) {
			if (fn()) return true;
			await sleep(1000);
		}
		throw new Error('タイムアウト: ' + label);
	}

	if (args.difficulty && ['easy', 'normal', 'hard'].includes(args.difficulty)) fes.config.difficulty = args.difficulty;
	if (typeof args.maxLoops === 'number') fes.config.maxLoops = args.maxLoops;
	if (typeof args.maxMinutes === 'number') fes.config.maxMinutes = args.maxMinutes;

	if (!/^\/(fesTop|fesReady|fesMatchConcert)/.test(location.pathname)) {
		// location.assign はフルリロードで、このツールの実行コンテキスト
		// ごと消えてしまう。開始引数は sessionStorage で sc-fes 本体へ
		// 受け渡し、移動先のページで sc-fes が自動開始する
		try {
			sessionStorage.setItem('sc-fes-autostart', JSON.stringify({
				difficulty: fes.config.difficulty,
				maxLoops: fes.config.maxLoops,
				maxMinutes: fes.config.maxMinutes,
			}));
		} catch (e) { /* noop */ }
		location.assign('https://shinycolors.enza.fun/fesTop');
		return { navigating: '/fesTop' };
	}
	// fesTop の初期画面 (参加ボタン) が出るまで待つ。対戦中・Ready・結果
	// 画面など周回途中の画面でも、そのまま sc-fes が引き継ぐ
	await waitFor(() => {
		const p = location.pathname;
		if (p === '/fesMatchConcert' || p === '/fesReady') return true;
		return (snap().buttons || []).some((b) => b && b.name === 'fesStartButton');
	}, 60000, 'fesTop の表示');
	return fes.start();
}
startFes.args = {
	start: 'bool[true]',
	difficulty: 'string[hard,select,easy,normal,hard]',
	maxLoops: 'number[0,slider,0,1,50]',
	maxMinutes: 'number[120,slider,120,10,600]',
};
