// アイドルロード (/idolRoad) の自動進行。
// 前提: ホーム画面かアイドルロード画面から開始する。
// 全てのアイドルについて、「進む」(road_forward_button) を押せる限り
// 押す。進行報酬ダイアログは ok_button、特訓数増加ダイアログは
// close_button で閉じる。
// 左の肖像列 (x≈258) は全アイドルが ID 順に並ぶ 1 本のスクロール
// ビューで、ユニットロゴはそのセクションへのジャンプにすぎない。
// そのため肖像列を上から順に処理する。選択中の肖像は buttons では
// なく candidates に出る点に注意。
// scAuto 実行下でも動くよう、ページ遷移はタップのみ (location.href を
// 使わない)、毎回スナップショットを読み直してからタップし、__scAuto の
// 状態には触れない。
async function idolRoad(ctx) {
	const args = (ctx && ctx.args) || {};
	const log = (ctx && ctx.log) || function (m) { console.log('[sc-tools] ' + m); };
	const result = { advanced: {}, total: 0, error: undefined };
	const maxSteps = args.maxSteps || 400;

	function snap() { try { return __scProbe.snapshot(); } catch (e) { return null; } }
	function sleepMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
	function allBtns(s) { return (s.buttons || []).concat(s.candidates || []); }
	function btn(s, name) { return allBtns(s).find(function (b) { return b.name === name && b.center; }) || null; }
	function texBtn(s, sub) {
		return allBtns(s).find(function (b) {
			return b.center && typeof b.id === 'string' && b.id.indexOf('tex:') === 0 && b.id.indexOf(sub) >= 0;
		}) || null;
	}
	function hasText(s, sub) { return (s.texts || []).some(function (t) { return t.text && t.text.indexOf(sub) >= 0; }); }
	function errorDialog(s) { return !!s && hasText(s, 'エラーが発生しました'); }
	async function tapPt(p) { if (p) await __scProbe.tap({ x: Math.round(p.x), y: Math.round(p.y) }); }
	async function tapBtn(b) { if (b && b.center) { await tapPt(b.center); return true; } return false; }
	async function swipe(x, y1, y2) {
		if (__scProbe.swipe) await __scProbe.swipe({ x: x, y: y1 }, { x: x, y: y2 }, { durationMs: 350 });
		await sleepMs(800);
	}

	// ---- 画面要素 ----
	function isRoad(s) { return !!s && s.scene && s.scene.path === '/idolRoad'; }
	function forwardBtn(s) { return texBtn(s, 'road_forward_button.png'); }
	function forwardActive(s) {
		const f = forwardBtn(s);
		return !!f && (f.via || []).indexOf('interactive') >= 0;
	}
	// 数字バッジ: (bx, by) 付近の数値テキスト。無ければ null (= 0 扱い)
	function badgeNear(s, bx, by) {
		const t = (s.texts || []).find(function (x) {
			return x.center && /^\d+$/.test((x.text || '').trim()) &&
				Math.abs(x.center.x - bx) <= 16 && Math.abs(x.center.y - by) <= 14;
		});
		return t ? parseInt(t.text, 10) : null;
	}
	function forwardBadge(s) { return badgeNear(s, 1100, 540); }
	function dialogOpen(s) {
		return hasText(s, 'アイドルロード進行報酬') || hasText(s, '特訓数増加') || hasText(s, '特訓段階が増加');
	}
	// 肖像列のアイコン (x≈258)。選択中は candidates に出る
	function portraits(s) {
		return allBtns(s).filter(function (b) {
			return b.center && typeof b.id === 'string' && b.id.indexOf('idols/icon/') >= 0 &&
				b.center.x >= 200 && b.center.x <= 320 && b.center.y >= 30 && b.center.y <= 635;
		}).map(function (b) {
			const m = /_(\d{10})\.png/.exec(b.id);
			return { btn: b, id: m ? m[1] : b.id, badge: badgeNear(s, 296, b.center.y - 35.7) };
		}).sort(function (a, b) { return a.btn.center.y - b.btn.center.y; });
	}
	function portraitsSig(s) {
		return portraits(s).map(function (p) { return p.id + '@' + Math.round(p.btn.center.y) + ':' + (p.badge || 0); }).join(',');
	}

	// ダイアログを閉じる。閉じたら true
	async function dismissDialogs(s) {
		if (hasText(s, 'アイドルロード進行報酬')) return tapBtn(texBtn(s, 'ok_button.png'));
		if (hasText(s, '特訓数増加') || hasText(s, '特訓段階が増加')) return tapBtn(texBtn(s, 'close_button.png'));
		if (hasText(s, '初心者ミッション達成')) {
			const to = allBtns(s).find(function (b) { return b.center && typeof b.id === 'string' && b.id.indexOf('beginner_missions/to_button') >= 0; });
			if (to) return tapBtn(to);
			return tapBtn(texBtn(s, 'ok_button.png'));
		}
		if (btn(s, 'btnOk') && hasText(s, 'ミッション達成')) return tapBtn(btn(s, 'btnOk'));
		return false;
	}

	// ロード画面へ (タップ遷移のみ): /home → idolButton → /idolPortal →
	// portalIdolRoadButton → /idolRoad
	async function gotoRoad() {
		for (let i = 0; i < 30; i++) {
			const s = snap();
			const path = s && s.scene && s.scene.path;
			if (isRoad(s)) {
				// チュートリアルダイアログ (closeButton があり進むボタンが無い) は閉じる
				if (!forwardBtn(s) && btn(s, 'closeButton')) { await tapBtn(btn(s, 'closeButton')); await sleepMs(800); continue; }
				return true;
			}
			if (errorDialog(s)) { result.error = 'error-dialog'; return false; }
			if (path === '/idolPortal') await tapBtn(btn(s, 'portalIdolRoadButton'));
			else if (path === '/home') await tapBtn(btn(s, 'idolButton'));
			else if (path) return false;
			await sleepMs(700);
		}
		return false;
	}

	// 肖像列を一番上まで戻す
	async function scrollPortraitsToTop() {
		for (let i = 0; i < 10; i++) {
			const s = snap();
			if (!s) return;
			const sig = portraitsSig(s);
			await swipe(258, 240, 460);
			const s2 = snap();
			if (s2 && portraitsSig(s2) === sig) return;
		}
	}

	// 選択中アイドルを進める限り進める。バッジ減を確認できた段数だけ数える
	async function advanceLoop(id) {
		let steps = 0;
		let stall = 0;
		while (result.total + steps < maxSteps && stall < 5) {
			const s = snap();
			if (!s || errorDialog(s)) { result.error = 'error-dialog'; break; }
			if (await dismissDialogs(s)) { await sleepMs(600); continue; }
			if (!forwardActive(s)) break;
			const before = forwardBadge(s);
			if (before === null) break;
			await tapBtn(forwardBtn(s));
			let confirmed = false;
			for (let w = 0; w < 16 && !confirmed; w++) {
				await sleepMs(500);
				const s2 = snap();
				if (!s2) break;
				if (await dismissDialogs(s2)) await sleepMs(400);
				const b2 = forwardBadge(s2);
				if (b2 !== null && b2 < before) confirmed = true;
				else if (b2 === null && !dialogOpen(s2)) confirmed = true;
			}
			if (confirmed) { steps++; stall = 0; } else stall++;
		}
		if (steps) {
			result.advanced[id] = (result.advanced[id] || 0) + steps;
			result.total += steps;
			log('idolRoad: ' + id + ' を ' + steps + ' 段進行 (累計 ' + result.total + ')');
		}
		return steps;
	}

	log('idolRoad: 開始');
	if (!await gotoRoad()) { if (!result.error) result.error = 'no-route'; log('idolRoad: ロード画面へ遷移できない'); return result; }
	await scrollPortraitsToTop();
	const done = new Set();
	let endStall = 0;
	for (let round = 0; round < 200 && !result.error; round++) {
		const s = snap();
		if (!s || errorDialog(s)) { result.error = 'error-dialog'; break; }
		if (await dismissDialogs(s)) { await sleepMs(600); continue; }
		const list = portraits(s);
		const todo = list.find(function (p) { return !done.has(p.id); });
		if (!todo) {
			// 見えている範囲は処理済み。下へ送って続きを探す
			const sig = portraitsSig(s);
			await swipe(258, 460, 240);
			const s2 = snap();
			if (s2 && portraitsSig(s2) === sig) { if (++endStall >= 2) break; }
			else endStall = 0;
			continue;
		}
		endStall = 0;
		if (!todo.badge) { done.add(todo.id); continue; }
		// 肖像が画面端に寄っていたら少しスクロールしてから選ぶ。
		// スクロールで動かない場合はそのままタップする (最終行は
		// y≈548 が最下位置で、それ以上送れないことがある)
		if (todo.btn.center.y > 560 || todo.btn.center.y < 90) {
			const sig = portraitsSig(s);
			if (todo.btn.center.y > 560) await swipe(258, 460, 330);
			else await swipe(258, 300, 420);
			const s2 = snap();
			if (s2 && portraitsSig(s2) !== sig) continue;
		}
		await tapBtn(todo.btn);
		await sleepMs(1000);
		await advanceLoop(todo.id);
		if (result.error) break;
		// 実際に 0 になったか肖像バッジで確認してから完了にする
		const s3 = snap();
		const now = s3 ? portraits(s3).find(function (x) { return x.id === todo.id; }) : null;
		if (!now || !now.badge) done.add(todo.id);
	}
	log('idolRoad: 完了 ' + JSON.stringify(result));
	return result;
}
idolRoad.args = { maxSteps: 'int[400]' };
