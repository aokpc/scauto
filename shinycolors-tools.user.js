// ==UserScript==
// @name         sc-tools (ShinyColors tools via __scProbe)
// @namespace    local.sc-tools
// @version      0.1.0
// @description  scripts/ の自動化関数を __scProbe.tools に登録する
// @match        https://shinycolors.enza.fun/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

/// <reference path="./sc-probe.d.ts" />
/// <reference path="./sc-tools.d.ts" />

/*
 * このファイルは tool/build-tools.mjs で生成されます。直接編集しないこと。
 * 編集は scripts/<関数名>.js 側で行い、`node tool/build-tools.mjs` で再生成する。
 * 収録ツール: claimAllTool
 */

(function () {
	'use strict';
	if (typeof unsafeWindow === "object") {
		var window = unsafeWindow;
	} else {
		var window = globalThis.window;
	}
	var probe = (typeof __scProbe !== 'undefined') ? __scProbe : window.__scProbe;
	if (!probe || !probe.tools) return;

	// ------------------------------------------------------------ scripts/claimAllTool.js
// claimAllTool: プレゼント + ミッションの全回収ツール。
//
// scripts/ の約束: 1 ファイル = 1 ツール関数。ファイル名と同名の関数を
// トップレベルに 1 つだけ定義する (export 文は書かない)。
// tool/build-tools.mjs が scripts/*.js をまとめて shinycolors-tools.user.js
// を生成し、各関数を __scProbe.tools に登録する。
// ヘルパーは関数の中に閉じる (他の scripts ファイルと名前が衝突しないように)。
//
// 使い方: __scProbe.run([{ tool: 'claimAll' }])  (claimAllTool でも可)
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
 * 引数は claimAllTool.args で宣言する (型記法は sc-tools.d.ts 参照)。
 * ctx.args の値が入る: { mission?: boolean, present?: boolean }。
 * 省略された項目は args の規定値 (どちらも true) で補う。
 * @param {ScToolContext} ctx
 * @returns {Promise<ScClaimAllResult>}
 */
async function claimAllTool(ctx) {
	/** @type {{ mission?: boolean, present?: boolean }} */
	var args = (ctx && ctx.args) || {};
	var doMission = args.mission !== false;
	var doPresent = args.present !== false;
	function sleepMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
	var log = (ctx && ctx.log) || function (m) {
		var c = null;
		try { c = __scProbe.getConsole(); } catch (e) { /* noop */ }
		try { (c || console).log('[sc-tools]', m); } catch (e) { /* noop */ }
	};
	function claimFindBtn(snap, pred) {
		var pools = [(snap && snap.buttons) || [], (snap && snap.candidates) || []];
		for (var p = 0; p < pools.length; p++) {
			for (var i = 0; i < pools[p].length; i++) {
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
		for (var i = 0; i < (tries || 20); i++) {
			var btn = claimFindBtn(__scProbe.snapshot(), pred);
			if (btn) return btn;
			await sleepMs(400);
		}
		return null;
	}
	// 受取結果ダイアログを閉じる (okButton / btnOk / tex:ok_button.png のいずれか)
	async function claimCloseDialog() {
		var btn = await claimWaitBtn(function (b) {
			return b.name === 'okButton' || b.name === 'btnOk' || b.id === 'tex:ok_button.png';
		}, 8);
		if (btn) { await __scProbe.tap(btn.center); return true; }
		var snap = __scProbe.snapshot();
		var img = ((snap && snap.images) || []).filter(function (im) { return im.file === 'ok_button.png'; })[0];
		if (img) { await __scProbe.tap(img.center); return true; }
		return false;
	}
	// present / mission 画面からホームへ戻る (back_button.png の中心をタップ)
	async function claimBackToHome() {
		var snap = __scProbe.snapshot();
		var back = claimFindBtn(snap, function (b) {
			return b.id === 'tex:back_button.png' ||
				(b.texture && b.texture.indexOf('back_button.png') === 0);
		});
		if (back) await __scProbe.tap(back.center);
		await claimWaitBtn(function (b) { return b.name === 'presentButton'; }, 15);
	}

	var result = { presents: 0, missions: {} };
	log('claimAll: 開始 present=' + doPresent + ' mission=' + doMission);
	// ---- プレゼント (args.present が false のときは丸ごとスキップ)
	if (doPresent) {
		var presentBtn = claimFindBtn(__scProbe.snapshot(), claimBtnIs('presentButton'));
		if (!presentBtn) { log('claimAll: presentButton がない (ホームから開始してください)'); return result; }
		await __scProbe.tap(presentBtn.center);
		await claimWaitBtn(claimBtnIs('btnAllReceive'), 20);
		for (var i = 0; i < 5; i++) {
			var s = __scProbe.snapshot();
			if (!claimFindBtn(s, claimBtnIs('btnReceive'))) break;
			var all = claimFindBtn(s, claimBtnIs('btnAllReceive'));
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
	var missionBtn = claimFindBtn(__scProbe.snapshot(), claimBtnIs('missionButton'));
	if (!missionBtn) { log('claimAll: missionButton がない'); return result; }
	await __scProbe.tap(missionBtn.center);
	await sleepMs(1500);
	// 初回 tips ダイアログ (forwardButton が目印) は閉じる
	var fwd = claimFindBtn(__scProbe.snapshot(), claimBtnIs('forwardButton'));
	if (fwd) {
		var close = claimFindBtn(__scProbe.snapshot(), claimBtnIs('closeButton'));
		if (close) { await __scProbe.tap(close.center); await sleepMs(800); }
	}
	/** @type {[string, number][]} */
	var tabs = [['daily', 110], ['weekly', 186], ['normal', 338], ['special', 414], ['event', 490]]; // fes 262 は対象外
	for (var t = 0; t < tabs.length; t++) {
		await __scProbe.tap({ x: 90, y: tabs[t][1] });
		await sleepMs(1200);
		result.missions[tabs[t][0]] = 0;
		for (var k = 0; k < 3; k++) {
			var ms = __scProbe.snapshot();
			var row = claimFindBtn(ms, claimBtnIs('tex:receive_button.png'));
			if (!row) break;
			var bulk = claimFindBtn(ms, claimBtnIs('allReceiveButton'));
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
claimAllTool.args = {
	mission: 'bool[true]',
	present: 'bool[true]',
};

	// ------------------------------------------------------------ 登録 (__scProbe.tools)
	probe.tools.claimAllTool = claimAllTool;
	probe.tools.claimAll = claimAllTool; // claimAllTool の別名 (末尾の Tool を除いた名前)
})();
