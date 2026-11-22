/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-tools.d.ts" />
// claimAll: プレゼント + ミッションの全回収ツール。
//
// scripts/ の約束: 1 ファイル = 1 ツール関数。ファイル名と同名の関数を
// トップレベルに 1 つだけ定義する (export 文は書かない)。
// tool/build-tools.mjs が scripts/*.js をまとめて shinycolors-tools.user.js
// を生成し、各関数を __scProbe.tools に登録する。
// ヘルパーは関数の中に閉じる (他の scripts ファイルと名前が衝突しないように)。
//
// 使い方: __scProbe.run([{ tool: 'claimAll' }])
// 前提: ホーム画面から開始する。
// 仕様メモ (実機確認 2026-11-19):
//   プレゼント: btnAllReceive で一括受取 (1 回 100 件まで)。btnReceive 行が
//     ある間だけ繰り返す。結果ダイアログは ok_button.png 系で閉じる。
//   ミッション: タブは x=90 に daily 110 / weekly 186 / fes 262 / normal 338
//     / special 414 / event 490。受取可能な行はボタン id 'tex:receive_button.png'
//     で判定する (receive_button.png の画像自体は行の地として常駐するので不可)。
//     一括ボタン allReceiveButton が無いタブは行ボタン自体をタップする。
//   fes タブは仕様上受け取ることができないので対象外 (タブ自体を開かない)。
/**
 * プレゼント + ミッションの一括受取。
 * fes ミッションは仕様上受け取れないため対象外。
 * 引数は claimAll.args で宣言する (型記法は sc-tools.d.ts 参照)。
 * ctx.args の値が入る: { mission?: boolean, present?: boolean }。
 * 省略された項目は args の規定値 (どちらも true) で補う。
 * @param {ScToolContext} ctx
 * @returns {Promise<ScClaimAllResult>}
 */
async function claimAll(ctx) {
	/** @type {{ mission?: boolean, present?: boolean }} */
	const args = (ctx && ctx.args) || {};
	const doMission = args.mission !== false;
	const doPresent = args.present !== false;
	function sleepMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
	const log = (ctx && ctx.log) || function (m) {
		let c = null;
		try { c = __scProbe.getConsole(); } catch (e) { /* noop */ }
		try { (c || console).log('[sc-tools]', m); } catch (e) { /* noop */ }
	};
	function claimFindBtn(snap, pred) {
		const pools = [(snap && snap.buttons) || [], (snap && snap.candidates) || []];
		for (let p = 0; p < pools.length; p++) {
			for (let i = 0; i < pools[p].length; i++) {
				if (pred(pools[p][i])) return pools[p][i];
			}
		}
		return null;
	}
	function claimBtnIs(name) {
		return function (b) { return b.name === name || b.id === name; };
	}
	// pred を満たすボタンが出るまで snapshot をポーリングする (約 400ms × n 回)
	async function claimWaitBtn(pred, tries) {
		for (let i = 0; i < (tries || 20); i++) {
			const btn = claimFindBtn(__scProbe.snapshot(), pred);
			if (btn) return btn;
			await sleepMs(400);
		}
		return null;
	}
	// 受取結果ダイアログを閉じる (okButton / btnOk / tex:ok_button.png のいずれか)
	async function claimCloseDialog() {
		const btn = await claimWaitBtn(function (b) {
			return b.name === 'okButton' || b.name === 'btnOk' || b.id === 'tex:ok_button.png';
		}, 8);
		if (btn) { await __scProbe.tap(btn.center); return true; }
		const snap = __scProbe.snapshot();
		const img = ((snap && snap.images) || []).filter(function (im) { return im.file === 'ok_button.png'; })[0];
		if (img) { await __scProbe.tap(img.center); return true; }
		return false;
	}
	// present / mission 画面からホームへ戻る (back_button.png の中心をタップ)
	async function claimBackToHome() {
		const snap = __scProbe.snapshot();
		const back = claimFindBtn(snap, function (b) {
			return b.id === 'tex:back_button.png' ||
				(b.texture && b.texture.indexOf('back_button.png') === 0);
		});
		if (back) await __scProbe.tap(back.center);
		await claimWaitBtn(function (b) { return b.name === 'presentButton'; }, 15);
	}

	const result = { presents: 0, missions: {} };
	log('claimAll: 開始 present=' + doPresent + ' mission=' + doMission);
	// ---- プレゼント (args.present が false のときは丸ごとスキップ)
	if (doPresent) {
		const presentBtn = claimFindBtn(__scProbe.snapshot(), claimBtnIs('presentButton'));
		if (!presentBtn) { log('claimAll: presentButton がない (ホームから開始してください)'); return result; }
		await __scProbe.tap(presentBtn.center);
		await claimWaitBtn(claimBtnIs('btnAllReceive'), 20);
		for (let i = 0; i < 5; i++) {
			const s = __scProbe.snapshot();
			if (!claimFindBtn(s, claimBtnIs('btnReceive'))) break;
			const all = claimFindBtn(s, claimBtnIs('btnAllReceive'));
			if (!all) break;
			await __scProbe.tap(all.center);
			result.presents++;
			await sleepMs(2500);
			await claimCloseDialog();
			await sleepMs(1000);
		}
		await claimBackToHome();
	}
	// ---- ミッション (args.mission が false のときは丸ごとスキップ)
	if (!doMission) { log('claimAll: 完了 ' + JSON.stringify(result)); return result; }
	const missionBtn = claimFindBtn(__scProbe.snapshot(), claimBtnIs('missionButton'));
	if (!missionBtn) { log('claimAll: missionButton がない'); return result; }
	await __scProbe.tap(missionBtn.center);
	await sleepMs(1500);
	// 初回 tips ダイアログ (forwardButton が目印) は閉じる
	const fwd = claimFindBtn(__scProbe.snapshot(), claimBtnIs('forwardButton'));
	if (fwd) {
		const close = claimFindBtn(__scProbe.snapshot(), claimBtnIs('closeButton'));
		if (close) { await __scProbe.tap(close.center); await sleepMs(800); }
	}
	/** @type {[string, number][]} */
	const tabs = [['daily', 110], ['weekly', 186], ['normal', 338], ['special', 414], ['event', 490]]; // fes 262 は対象外
	for (let t = 0; t < tabs.length; t++) {
		await __scProbe.tap({ x: 90, y: tabs[t][1] });
		await sleepMs(1200);
		result.missions[tabs[t][0]] = 0;
		for (let k = 0; k < 3; k++) {
			const ms = __scProbe.snapshot();
			const row = claimFindBtn(ms, claimBtnIs('tex:receive_button.png'));
			if (!row) break;
			const bulk = claimFindBtn(ms, claimBtnIs('allReceiveButton'));
			await __scProbe.tap(bulk ? bulk.center : row.center);
			result.missions[tabs[t][0]]++;
			await sleepMs(2500);
			await claimCloseDialog();
			await sleepMs(1000);
		}
	}
	await claimBackToHome();
	log('claimAll: 完了 ' + JSON.stringify(result));
	return result;
}

// 引数宣言 (scheadless WebUI が読み取り、入力フォームを生成する)。
// 記法: "TYPE" または "TYPE[規定値,...]" (詳細は sc-tools.d.ts の
// ScToolArgsSpec のコメント参照)。キーを SECTION_NAME の形にすると
// WebUI では SECTION ごとの枠に分かれて表示される。
claimAll.args = {
	mission: 'bool[true]',
	present: 'bool[true]',
};
