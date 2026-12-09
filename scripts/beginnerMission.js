/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-tools.d.ts" />
// beginnerMission: 初心者ミッションの自動受取 + ガイダンス追従で進めるツール。
//
// scripts/ の約束: 1 ファイル = 1 ツール関数。ファイル名と同名の関数を
// トップレベルに 1 つだけ定義する (export 文は書かない)。
// tool/build-tools.mjs が scripts/*.js をまとめて shinycolors-tools.user.js
// を生成し、各関数を __scProbe.tools に登録する。
// ヘルパーは関数の中に閉じる (他の scripts ファイルと名前が衝突しないように)。
//
// 使い方: __scProbe.run([{ tool: 'beginnerMission' }])
// 前提: どの画面からでもよい (ボードへの移動はタップ遷移のみで行う。
// location.href は使わないので WebUI のタスク実行がページ再読み込みで
// 死ぬことはない)。
//
// 仕様メモ (実機確認 2026-12-09, アカウント Lv.27 時点のボードで検証):
//   ボード: /beginnerMission/3 (直接 URL) でも /producerDesk のサブビュー
//     (ホーム右上 rightCircleButton → Pデスク → beginnerMissionButton)
//     でも同じ UI。scene.path ではなく stamp_button 画像の有無で判定する。
//     セルは 5x5 グリッド (中心 x = 405/559/713/867/1021,
//     y = 88/181/274/367/460)、ボタン path は .../0/3/1/<番号>。
//   セルの状態 (セル中心に対する画像で判定):
//     達成: stamp_mission_clear.png が中心に重なる
//     受取可能: stamp_clear_mark.png が中心 (+62,-29) にある
//     ロック: stamp_misson_lock.png (綴りは misson) が中心 (+63,-32) にある
//   詳細パネル (下部): 選択中セルの操作ボタンが (1022,573) に出る。
//     受取可能 → tex:receive_button.png / 未達成 → tex:to_*_button.png
//     (画面へのジャンプ) / ロック → tex:detail_button.png /
//     25 番 (全クリア) → ボタンなし。
//   受取フロー: セル → 詳細の receive_button → 達成ダイアログの
//     receive_button (568,550) → 報酬受け取りダイアログの ok_button
//     (568,463)。受け取ると選択は最初の未達成セルへ自動で戻る。
//   進める: ジャンプ先では上部にミッションバナー
//     (beginner_mission_navigation_tutorial_base.png) が出て、
//     はづきのガイダンス (navi_icon.png の吹き出し + finger_left/right.png
//     の指さし) が進路を示す。本ツールはガイダンスに従うのみ:
//       指 → 指先が指す要素をタップ / 吹き出し → タップで送る。
//     ガイダンスが終わった先 (例: トレーニング/特訓の実行画面、
//     フェス編成のメンバー選択) ではそれ以上操作せずボードへ戻る。
//   達成ポップアップ: 「初心者ミッション達成」テキスト + ok_button +
//     beginner_missions/to_button/*.png (ボードへ直行するボタン)。
//     to_button があればそちらを押す。
/**
 * 初心者ミッションの受取と、ガイダンス追従による進行。
 * 引数は beginnerMission.args で宣言する (型記法は sc-tools.d.ts 参照)。
 * ctx.args の値が入る: { claim?: boolean, progress?: boolean }。
 * 省略された項目は args の規定値 (どちらも true) で補う。
 * @param {ScToolContext} ctx
 * @returns {Promise<ScBeginnerMissionResult>}
 */
async function beginnerMission(ctx) {
	/** @type {{ claim?: boolean, progress?: boolean }} */
	const args = (ctx && ctx.args) || {};
	const doClaim = args.claim !== false;
	const doProgress = args.progress !== false;
	function sleepMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
	const log = (ctx && ctx.log) || function (m) {
		let c = null;
		try { c = __scProbe.getConsole(); } catch (e) { /* noop */ }
		try { (c || console).log('[sc-tools]', m); } catch (e) { /* noop */ }
	};
	const XS = [405, 559, 713, 867, 1021];
	const YS = [88, 181, 274, 367, 460];
	/** @type {ScBeginnerMissionResult} */
	const result = { claimed: [], achieved: [], stopped: [] };

	function snap() { return __scProbe.snapshot(); }
	function cellCenter(n) { return { x: XS[(n - 1) % 5], y: YS[Math.floor((n - 1) / 5)] }; }
	function findBtn(s, pred) {
		const pools = [(s && s.buttons) || [], (s && s.candidates) || []];
		for (let p = 0; p < pools.length; p++) {
			for (let i = 0; i < pools[p].length; i++) {
				if (pools[p][i].center && pred(pools[p][i])) return pools[p][i];
			}
		}
		return null;
	}
	async function tapPt(x, y) { await __scProbe.tap({ x: Math.round(x), y: Math.round(y) }); }
	// pred(snapshot) が真になるまでポーリングする (約 500ms × n 回)
	async function waitFor(pred, tries) {
		for (let i = 0; i < (tries || 20); i++) {
			const s = snap();
			if (s && pred(s)) return s;
			await sleepMs(500);
		}
		return null;
	}
	function near(v, base, tol) { return Math.abs(v - base) <= tol; }
	// ボードの全セル状態を読む。ボードでなければ null。
	function readBoard(s) {
		const imgs = ((s && s.images) || []).filter(function (i) { return i.center; });
		const bases = imgs.filter(function (i) { return i.file.indexOf('beginner_missions/stamp_button/') >= 0; });
		if (bases.length < 20) return null;
		/** @type {Record<number, { achieved: boolean, claimable: boolean, locked: boolean }>} */
		const cells = {};
		for (let n = 1; n <= 25; n++) {
			const c = cellCenter(n);
			cells[n] = {
				achieved: imgs.some(function (i) { return i.file.indexOf('stamp_mission_clear') >= 0 && near(i.center.x, c.x, 14) && near(i.center.y, c.y, 14); }),
				claimable: imgs.some(function (i) { return i.file.indexOf('stamp_clear_mark') >= 0 && near(i.center.x, c.x + 62, 14) && near(i.center.y, c.y - 29, 14); }),
				locked: imgs.some(function (i) { return i.file.indexOf('stamp_misson_lock') >= 0 && near(i.center.x, c.x + 63, 14) && near(i.center.y, c.y - 32, 14); }),
			};
		}
		return cells;
	}
	function onBoard(s) { return !!readBoard(s); }
	// 詳細パネルの操作ボタン (1022,573 のスロット) を分類する
	function detailAction(s) {
		const b = findBtn(s, function (x) { return x.center.x >= 950 && x.center.y >= 520; });
		if (!b) return { kind: 'none', btn: null };
		if (b.id === 'tex:receive_button.png') return { kind: 'receive', btn: b };
		if (b.id === 'tex:detail_button.png') return { kind: 'detail', btn: b };
		if (/to_.*_button/.test(b.id || '') || (b.name && /^to[A-Z]/.test(b.name))) return { kind: 'jump', btn: b };
		return { kind: 'other', btn: b };
	}
	function hasText(s, needle) {
		return ((s && s.texts) || []).some(function (t) { return t.text && t.text.indexOf(needle) >= 0; });
	}
	function isErrorDialog(s) { return hasText(s, 'エラーが発生しました'); }
	// 達成ポップアップが出ていればボード直行ボタン (無ければ OK) を押す。押したら true
	async function dismissAchPopup(s) {
		if (!hasText(s, '初心者ミッション達成')) return false;
		const to = findBtn(s, function (b) { return (b.id || '').indexOf('beginner_missions/to_button/') >= 0; });
		const ok = findBtn(s, function (b) { return b.id === 'tex:ok_button.png'; });
		const b = to || ok;
		if (b) { await tapPt(b.center.x, b.center.y); await sleepMs(1500); }
		return true;
	}
	// エラーダイアログ: 再読み込みを押して打ち切る (ページが再読み込みされる)
	async function abortOnError(s) {
		if (!isErrorDialog(s)) return false;
		log('beginnerMission: エラーダイアログを検出。再読み込みして終了します');
		result.error = 'error-dialog';
		const b = findBtn(s, function (x) { return (x.labels || []).some(function (l) { return l.indexOf('再読み込み') >= 0; }); });
		if (b) await tapPt(b.center.x, b.center.y);
		return true;
	}

	// ---- 受取 ----
	async function claimOne(n) {
		const c = cellCenter(n);
		await tapPt(c.x, c.y);
		const s1 = await waitFor(function (s) { return detailAction(s).kind === 'receive'; }, 12);
		if (!s1) { log('beginnerMission: セル ' + n + ' の受取ボタンが出ない'); return false; }
		const d = detailAction(s1);
		await tapPt(d.btn.center.x, d.btn.center.y);
		await sleepMs(1000);
		// 達成ダイアログの receive_button (中央 568,550)
		const s2 = await waitFor(function (s) {
			return !!findBtn(s, function (b) { return b.id === 'tex:receive_button.png' && b.center.x < 800; });
		}, 12);
		if (!s2) { log('beginnerMission: セル ' + n + ' の達成ダイアログが出ない'); return false; }
		const rb = findBtn(s2, function (b) { return b.id === 'tex:receive_button.png' && b.center.x < 800; });
		await tapPt(rb.center.x, rb.center.y);
		await sleepMs(1000);
		// 報酬受け取りダイアログの OK
		const s3 = await waitFor(function (s) {
			return !!findBtn(s, function (b) { return b.id === 'tex:ok_button.png'; });
		}, 12);
		if (!s3) { log('beginnerMission: セル ' + n + ' の報酬ダイアログが出ない'); return false; }
		const ok = findBtn(s3, function (b) { return b.id === 'tex:ok_button.png'; });
		await tapPt(ok.center.x, ok.center.y);
		await sleepMs(1000);
		const done = await waitFor(function (s) {
			const cells = readBoard(s);
			return !!cells && !cells[n].claimable;
		}, 12);
		if (done) { result.claimed.push(n); log('beginnerMission: ミッション ' + n + ' を受け取り'); return true; }
		log('beginnerMission: セル ' + n + ' の受取を確認できず');
		return false;
	}
	async function claimPhase() {
		for (let round = 0; round < 30; round++) {
			const s = snap();
			if (!s || !onBoard(s)) return;
			if (await abortOnError(s)) return;
			const cells = readBoard(s);
			const targets = Object.keys(cells).map(Number).filter(function (n) { return cells[n].claimable; });
			if (!targets.length) return;
			const okClaim = await claimOne(targets[0]);
			if (!okClaim) return; // 同じセルで回り続けない
		}
	}

	// ---- ガイダンス追従 ----
	// 指先 (較正済み: 実機の finger_left/right 画像で指先は
	// 左端/右端の上寄り) と、タップ候補点の列を作る
	function fingerPoints(s, finger) {
		const bb = finger.bounds || { x: finger.center.x - 70, y: finger.center.y - 45, width: 140, height: 90 };
		const left = finger.file.indexOf('finger_left') >= 0;
		const tipX = Math.round(left ? bb.x + bb.width * 0.05 : bb.x + bb.width * 0.95);
		const tipY = Math.round(bb.y + bb.height * 0.10);
		const pts = [];
		const pools = [
			(s.buttons || []).concat(s.candidates || []).filter(function (b) { return b.center; }),
			(s.images || []).filter(function (i) { return i.center; }),
		];
		for (let p = 0; p < pools.length; p++) {
			let best = null, ba = Infinity;
			for (let i = 0; i < pools[p].length; i++) {
				const e = pools[p][i].bounds;
				if (!e) continue;
				if (tipX >= e.x - 8 && tipX <= e.x + e.width + 8 && tipY >= e.y - 8 && tipY <= e.y + e.height + 8) {
					const area = e.width * e.height;
					if (area < ba) { ba = area; best = pools[p][i]; }
				}
			}
			if (best) { pts.push({ x: best.center.x, y: best.center.y, label: 'elem' }); break; }
		}
		pts.push({ x: tipX, y: tipY, label: 'tip' });
		let ni = null, nd = Infinity;
		const imgs = (s.images || []).filter(function (i) { return i.center; });
		for (let i = 0; i < imgs.length; i++) {
			if (/finger|mask|navigation|navi_icon/.test(imgs[i].file)) continue;
			const dd = Math.hypot(imgs[i].center.x - tipX, imgs[i].center.y - tipY);
			if (dd < nd) { nd = dd; ni = imgs[i]; }
		}
		if (ni && nd <= 160) pts.push({ x: ni.center.x, y: ni.center.y, label: 'img' });
		pts.push({ x: tipX, y: tipY - 35, label: 'tip-up' });
		pts.push({ x: tipX, y: tipY + 35, label: 'tip-down' });
		return pts;
	}
	// ジャンプ先でガイダンスに従う。戻り値: { outcome, scene }
	// outcome: 'achieved' | 'guidance-ended' | 'no-guidance' | 'stall' | 'error' | 'board'
	async function followGuidance(n) {
		let sawBanner = false;
		let lastSig = '', sameCount = 0;
		for (let step = 0; step < 90; step++) {
			const s = snap();
			if (!s) { await sleepMs(800); continue; }
			if (isErrorDialog(s)) { await abortOnError(s); return { outcome: 'error', scene: s.scene && s.scene.path }; }
			if (hasText(s, '初心者ミッション達成')) {
				await dismissAchPopup(s);
				return { outcome: 'achieved', scene: s.scene && s.scene.path };
			}
			if (onBoard(s)) return { outcome: 'board', scene: s.scene && s.scene.path };
			const imgs = (s.images || []).filter(function (i) { return i.center; });
			const banner = imgs.some(function (i) { return i.file.indexOf('beginner_mission_navigation') >= 0; });
			const finger = imgs.filter(function (i) { return /finger_(left|right)/.test(i.file); })[0] || null;
			const navi = imgs.filter(function (i) { return i.file.indexOf('navi_icon') >= 0; })[0] || null;
			if (banner) sawBanner = true;
			let sig, act;
			if (finger) {
				const pts = fingerPoints(s, finger);
				const p = pts[Math.min(sameCount, pts.length - 1)];
				sig = 'F' + Math.round(finger.center.x / 20) + ',' + Math.round(finger.center.y / 20) + '@' + (s.scene && s.scene.path);
				act = async function () {
					log('beginnerMission[' + n + ']: 指さし ' + p.label + ' -> (' + Math.round(p.x) + ',' + Math.round(p.y) + ')');
					await tapPt(p.x, p.y);
					await sleepMs(1200);
				};
			} else if (navi) {
				const ny = Math.round(navi.center.y);
				const naviText = (s.texts || []).filter(function (t) { return t.center && Math.abs(t.center.y - ny) < 70 && t.center.x > 240; }).map(function (t) { return t.text; }).join('|').slice(0, 40);
				sig = 'N:' + naviText + '@' + (s.scene && s.scene.path);
				act = async function () {
					await tapPt(620, ny);
					await sleepMs(900);
				};
			} else if (!banner) {
				if (sawBanner) return { outcome: 'guidance-ended', scene: s.scene && s.scene.path };
				if (step >= 6) return { outcome: 'no-banner', scene: s.scene && s.scene.path };
				await sleepMs(800);
				continue;
			} else {
				return { outcome: 'no-guidance', scene: s.scene && s.scene.path };
			}
			if (sig === lastSig) {
				sameCount++;
				if (sameCount >= 6) return { outcome: 'stall', scene: s.scene && s.scene.path };
			} else { sameCount = 0; lastSig = sig; }
			await act();
		}
		return { outcome: 'stall', scene: null };
	}

	// ---- ボードへの帰還 (タップ遷移のみ) ----
	async function returnToBoard() {
		for (let i = 0; i < 16; i++) {
			const s = snap();
			if (!s) { await sleepMs(1000); continue; }
			if (onBoard(s)) return true;
			if (isErrorDialog(s)) { await abortOnError(s); return false; }
			if (await dismissAchPopup(s)) continue;
			// ホームの通常ミッション達成ポップアップは OK で閉じる
			const homeOk = findBtn(s, function (b) { return b.name === 'btnOk'; });
			const homeTo = findBtn(s, function (b) { return b.name === 'btnToMission'; });
			if (homeOk && homeTo) { await tapPt(homeOk.center.x, homeOk.center.y); await sleepMs(1200); continue; }
			const path = s.scene && s.scene.path;
			if (path === '/home') {
				const rc = findBtn(s, function (b) { return b.name === 'rightCircleButton'; });
				if (rc) { await tapPt(rc.center.x, rc.center.y); await sleepMs(2500); continue; }
			}
			const bm = findBtn(s, function (b) { return b.name === 'beginnerMissionButton'; });
			if (bm) {
				await tapPt(bm.center.x, bm.center.y);
				const arrived = await waitFor(onBoard, 20);
				if (arrived) return true;
				continue;
			}
			const back = findBtn(s, function (b) { return b.id === 'tex:back_button.png'; });
			if (back) { await tapPt(back.center.x, back.center.y); await sleepMs(1800); continue; }
			await sleepMs(1000);
		}
		return onBoard(snap());
	}

	// ---- 進行 ----
	async function progressOne(n) {
		const c = cellCenter(n);
		await tapPt(c.x, c.y);
		const s1 = await waitFor(function (s) { return detailAction(s).kind !== 'none'; }, 12);
		if (!s1) {
			// ボード表示中なら「詳細にボタンがないセル」 (25 番など) として記録
			const sB = snap();
			if (sB && onBoard(sB)) {
				result.stopped.push({ mission: n, scene: (sB.scene && sB.scene.path) || '', reason: 'no-button' });
				log('beginnerMission: ミッション ' + n + ' は詳細にボタンなし');
			} else {
				log('beginnerMission: セル ' + n + ' の詳細が出ない');
			}
			return;
		}
		const d = detailAction(s1);
		if (d.kind === 'receive') { if (doClaim) await claimOne(n); return; }
		if (d.kind !== 'jump') {
			result.stopped.push({ mission: n, scene: (s1.scene && s1.scene.path) || '', reason: d.kind === 'detail' ? 'locked' : 'no-button' });
			log('beginnerMission: ミッション ' + n + ' は進められない (' + d.kind + ')');
			return;
		}
		log('beginnerMission: ミッション ' + n + ' のガイダンスへ');
		await tapPt(d.btn.center.x, d.btn.center.y);
		await sleepMs(2500);
		const g = await followGuidance(n);
		log('beginnerMission: ミッション ' + n + ' ガイダンス結果 ' + g.outcome + ' @ ' + (g.scene || ''));
		await returnToBoard();
		const s2 = snap();
		const cells = s2 && readBoard(s2);
		if (cells && cells[n].achieved) {
			result.achieved.push(n);
			if (doClaim) await claimPhase();
		} else if (g.outcome !== 'achieved') {
			result.stopped.push({ mission: n, scene: g.scene || '', reason: g.outcome });
		} else {
			// ポップアップは出たがボード未反映: 達成扱いにしない
			result.stopped.push({ mission: n, scene: g.scene || '', reason: 'unconfirmed' });
		}
	}
	async function progressPhase() {
		for (let n = 1; n <= 25; n++) {
			if (result.error) return;
			const s = snap();
			if (!s || !onBoard(s)) { if (!await returnToBoard()) return; }
			const cells = readBoard(snap());
			if (!cells) return;
			if (cells[n].achieved) continue;
			if (cells[n].locked) {
				const sL = snap();
				result.stopped.push({ mission: n, scene: (sL && sL.scene && sL.scene.path) || '', reason: 'locked' });
				log('beginnerMission: ミッション ' + n + ' はロック中');
				continue;
			}
			await progressOne(n);
		}
	}

	// ---- 本体 ----
	log('beginnerMission: 開始 claim=' + doClaim + ' progress=' + doProgress);
	if (!await returnToBoard()) {
		log('beginnerMission: ボードへ移動できず終了');
		result.error = result.error || 'no-board';
		return result;
	}
	if (doClaim) await claimPhase();
	if (doProgress && !result.error) await progressPhase();
	if (doClaim && !result.error) { await returnToBoard(); await claimPhase(); }
	log('beginnerMission: 完了 ' + JSON.stringify(result));
	return result;
}

// 引数宣言 (scheadless WebUI が読み取り、入力フォームを生成する)。
beginnerMission.args = {
	claim: 'bool[true]',
	progress: 'bool[true]',
};
