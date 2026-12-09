// 特訓 (/evolution) の自動実行。
// 前提: ホーム画面か特訓アイドル選択画面から開始する。
// プロデュースアイドル一覧に出ているものをタップし、maxButton →
// evolutionButton → 確認 (evolution_start_button) で特訓し、一覧に戻る。
// 特訓したアイドルは一覧から消える (素材を使い切るか最大まで特訓) ので、
// 一覧が空になるまで繰り返す。終わったらサポートアイドル一覧も同様に行う。
// 素材は同カード行のみ使う。はづき行 (アイテム) は使わない:
// はづき行の maxButton は押さず、確認ダイアログの「特訓を有効にする」
// チェックも入れない。同カードが 0 枚で選択数が 0 のアイドルは
// スキップして結果に記録する。
async function autoEvolution(ctx) {
	const args = (ctx && ctx.args) || {};
	const log = (ctx && ctx.log) || function (m) { console.log('[sc-tools] ' + m); };
	const result = { produce: [], support: [], skipped: [], error: undefined };
	const doProduce = args.produce !== false;
	const doSupport = args.support !== false;

	function snap() { try { return __scProbe.snapshot(); } catch (e) { return null; } }
	function sleepMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
	async function waitFor(fn, tries) {
		for (let i = 0; i < (tries || 20); i++) {
			const s = snap();
			if (s && fn(s)) return s;
			await sleepMs(500);
		}
		return null;
	}
	function btn(s, name) {
		return (s.buttons || []).concat(s.candidates || []).find(function (b) { return b.name === name && b.center; }) || null;
	}
	function texBtn(s, sub) {
		return (s.buttons || []).concat(s.candidates || []).find(function (b) {
			return b.center && typeof b.id === 'string' && b.id.indexOf('tex:') === 0 && b.id.indexOf(sub) >= 0;
		}) || null;
	}
	function hasText(s, sub) {
		return (s.texts || []).some(function (t) { return t.text && t.text.indexOf(sub) >= 0; });
	}
	async function tapPt(p) { await __scProbe.tap({ x: Math.round(p.x), y: Math.round(p.y) }); }
	async function tapBtn(b) { if (b && b.center) { await tapPt(b.center); return true; } return false; }

	// ---- 画面判定 ----
	// 一覧のアイコン種別: 'produce' | 'support' | null
	// (support_idols/icon/ は idols/icon/ を含むので support を先に判定)
	function iconKind(b) {
		if (!b || typeof b.id !== 'string') return null;
		if (b.id.indexOf('support_idols/icon/') >= 0) return 'support';
		if (b.id.indexOf('idols/icon/') >= 0) return 'produce';
		return null;
	}
	function cardId(b) {
		const m = /(\d{10})\.png/.exec(b.id || '');
		return m ? m[1] : b.id;
	}
	function listIcons(s, kind) {
		return (s.buttons || []).filter(function (b) { return iconKind(b) === kind && b.center; })
			.sort(function (a, b2) { return (a.center.y - b2.center.y) || (a.center.x - b2.center.x); });
	}
	function isList(s) {
		return !!s && s.scene && s.scene.path === '/evolution' && hasText(s, '特訓アイドル選択') && !btn(s, 'maxButton');
	}
	// 現在アクティブなタブ (タブ画像 idol_button_on / support_idol_button_on)
	function activeKind(s) {
		const files = (s.images || []).map(function (i) { return i.file || ''; });
		if (files.some(function (f) { return f.indexOf('support_idol_button_on.png') >= 0; })) return 'support';
		if (files.some(function (f) { return f.indexOf('idol_button_on.png') >= 0; })) return 'produce';
		return null;
	}
	function isExec(s) { return !!s && !!btn(s, 'maxButton'); }
	function errorDialog(s) { return !!s && hasText(s, 'エラーが発生しました'); }

	// 特訓について チュートリアルが出ていれば閉じる
	async function closeTutorial() {
		const s = snap();
		if (s && hasText(s, '特訓について') && btn(s, 'closeButton')) {
			await tapBtn(btn(s, 'closeButton'));
			await sleepMs(800);
		}
	}

	// 特訓画面へ (タップ遷移のみ)。遷移が遅いことがあるので状態を見て
	// 繰り返しタップする: /home → idolButton → /idolPortal →
	// btnPortalSpecialTraining → /evolution
	async function gotoEvolution() {
		for (let i = 0; i < 30; i++) {
			const s = snap();
			const path = s && s.scene && s.scene.path;
			if (path === '/evolution') { await closeTutorial(); return true; }
			if (errorDialog(s)) { result.error = 'error-dialog'; return false; }
			if (path === '/idolPortal') await tapBtn(btn(s, 'btnPortalSpecialTraining'));
			else if (path === '/home') await tapBtn(btn(s, 'idolButton'));
			else if (path) return false;
			await sleepMs(700);
		}
		return false;
	}

	// 実行画面で選択中の同カード行の素材数。素材行は複数あることがある
	// (同カード行 + はづき行など、行ごとに数値テキスト @ (859, 161/274))。
	// 同カード行は最上段なので、最も上の数値テキストを読む
	function selectedCount(s) {
		const rows = (s.texts || []).filter(function (x) {
			return x.center && /^\d+$/.test((x.text || '').trim()) &&
				x.center.x >= 790 && x.center.x <= 930 && x.center.y >= 130 && x.center.y <= 330;
		}).sort(function (a, b) { return a.center.y - b.center.y; });
		return rows.length ? parseInt(rows[0].text, 10) : null;
	}
	// 同カード行 (最上段) の maxButton。はづき行の maxButton は押さない
	function dupeMaxButton(s) {
		const rows = (s.buttons || []).filter(function (b) { return b.name === 'maxButton' && b.center; })
			.sort(function (a, b) { return a.center.y - b.center.y; });
		return rows.length ? rows[0] : null;
	}

	// 結果オーバーレイ (特訓結果) の close を全ページ分閉じる
	async function closeResult() {
		for (let i = 0; i < 5; i++) {
			const s = snap();
			const c = s && texBtn(s, 'close_button.png');
			if (!c) return;
			await tapBtn(c);
			await sleepMs(900);
		}
	}

	// 一覧に戻る
	async function backToList() {
		const s = snap();
		const b = s && texBtn(s, 'back_button.png');
		if (b) await tapBtn(b);
		return !!(await waitFor(function (x) { return isList(x); }, 14));
	}

	// アイコン 1 件を特訓する: 'done' | 'skip' | 'error'
	async function evolveOne(icon) {
		const id = cardId(icon);
		await tapPt(icon.center);
		let s = await waitFor(function (x) { return isExec(x); }, 14);
		if (!s) { if (!isList(snap())) await backToList(); return 'skip'; }
		if (errorDialog(s)) return 'error';
		// 同カード行の maxButton だけを押す (はづき行は使わない)。
		// 反映が遅れることがあるので、選択数が増えるまで少し待って読み直す
		await tapBtn(dupeMaxButton(s));
		let n = null;
		for (let i = 0; i < 6; i++) {
			await sleepMs(500);
			s = snap();
			n = s ? selectedCount(s) : null;
			if (n) break;
		}
		if (!n) {
			log('autoEvolution: ' + id + ' は選択数 0 のためスキップ');
			await backToList();
			return 'skip';
		}
		await tapBtn(btn(s, 'evolutionButton'));
		s = await waitFor(function (x) { return !!texBtn(x, 'evolution_start_button.png'); }, 12);
		if (!s) { await backToList(); return 'skip'; }
		// はづきは使わないので「特訓を有効にする」チェックは入れない
		// (同カードのみの特訓ではこのダイアログ自体が出ない)
		await tapBtn(texBtn(s, 'evolution_start_button.png'));
		s = await waitFor(function (x) { return hasText(x, '特訓結果') || !!texBtn(x, 'close_button.png'); }, 24);
		if (!s) return 'error';
		await closeResult();
		await backToList();
		return 'done';
	}

	// タブ側の一覧を空 (または全件スキップ) になるまで処理する
	async function processTab(kind) {
		const tabName = kind === 'produce' ? 'userIdol' : 'userSupportIdol';
		// 表示中の一覧が対象タブになるまで切り替える。判定はアイコン種別
		// (表示されている一覧そのもの) を主に、空の一覧ではタブ画像で補う
		let onTab = false;
		for (let i = 0; i < 24 && !onTab; i++) {
			const s = snap();
			if (!s || !isList(s)) { await sleepMs(600); continue; }
			const cur = listIcons(s, 'produce').length ? 'produce'
				: (listIcons(s, 'support').length ? 'support' : null);
			if (cur === kind) onTab = true;
			else if (cur === null && activeKind(s) === kind) onTab = true;
			else if (cur === null && activeKind(s) === null) await sleepMs(600);
			else { await tapBtn(btn(s, tabName)); await sleepMs(800); }
		}
		if (!onTab) { result.error = 'tab-switch'; return; }
		let s = snap();
		const skipped = new Set(result.skipped);
		let stall = 0;
		let emptyCount = 0;
		for (let i = 0; i < 80; i++) {
			s = snap();
			if (!s || errorDialog(s)) { result.error = 'error-dialog'; return; }
			if (!isList(s)) { if (!await backToList()) { result.error = 'no-list'; return; } s = snap(); }
			const visible = listIcons(s, kind).filter(function (b) { return b.center.y <= 600; });
			const todo = visible.filter(function (b) { return !skipped.has(cardId(b)); });
			if (!todo.length) {
				// 見えている範囲は処理済み。下に残っていればスクロールして確認
				const all = listIcons(s, kind);
				if (!all.length) {
					// 描画前の一時的な空と区別するため、空が続いた場合だけ終了
					if (++emptyCount >= 3) return;
					await sleepMs(800);
					continue;
				}
				emptyCount = 0;
				if (++stall >= 3) return;
				if (__scProbe.swipe) await __scProbe.swipe({ x: 650, y: 460 }, { x: 650, y: 240 }, { durationMs: 350 });
				await sleepMs(900);
				continue;
			}
			stall = 0;
			const icon = todo[0];
			const id = cardId(icon);
			const r = await evolveOne(icon);
			if (r === 'error') { result.error = 'evolution-failed'; return; }
			if (r === 'done') { result[kind].push(id); log('autoEvolution: ' + kind + ' ' + id + ' を特訓'); }
			else { skipped.add(id); result.skipped.push(id); }
		}
	}

	log('autoEvolution: 開始 produce=' + doProduce + ' support=' + doSupport);
	if (!await gotoEvolution()) { result.error = 'no-route'; log('autoEvolution: 特訓画面へ遷移できない'); return result; }
	if (doProduce) await processTab('produce');
	if (!result.error && doSupport) await processTab('support');
	log('autoEvolution: 完了 ' + JSON.stringify(result));
	return result;
}
autoEvolution.args = { produce: 'bool[true]', support: 'bool[true]' };
