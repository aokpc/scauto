// ==UserScript==
// @name         sc-step
// @namespace    local.sc-step
// @version      0.1.0
// @description  S.T.E.P.編のプロデュース実行本体 (stepState + 週間スケジュール/オーディション/成長の自動実行)。sc-probe の後に読み込むこと。
// @match        https://shinycolors.enza.fun/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

/// <reference path="./sc-probe.d.ts" />
/// <reference path="./sc-step.d.ts" />

(function () {
	'use strict';
	if (typeof window !== 'undefined' && window.__scStep) return;
	// unsafeWindow がある環境 (Tampermonkey) ではページ側 window を使う。
	// この代入は var の巻き上げに依存するため var のままにする (意図的)。
	if (typeof unsafeWindow !== 'undefined') { var window = unsafeWindow; } else { var window = globalThis.window; }

	const VERSION = '0.1.0';

	// プローブに文脈が無ければ STEP 用を追加する (sc-auto 登録済みなら何もしない)。
	// 判定は stepState の構造判定が主で、文脈は表示・相互運用のための補助。
	(function registerContexts() {
		const probe = window.__scProbe;
		if (!probe || !Array.isArray(probe.contexts) || typeof probe.setContexts !== 'function') return;
		const need = [
			{ name: 'step', priority: 0, conditions: [{ path: '/produce' }, { image: 'produce_header_fifth_base.png' }] },
		];
		const have = new Set(probe.contexts.map((c) => c && c.name));
		const add = need.filter((c) => !have.has(c.name));
		if (add.length) { try { probe.setContexts(probe.contexts.concat(add)); } catch (e) { /* noop */ } }
	})();

	/** @type {ScStepConfig} */
	const config = {
		pollMs: 700,
		maxMinutes: 180,
		autoMaxMinutes: 0, // sc-auto 起動時の maxMinutes (0 = 自分の maxMinutes)
		mode: 2, // 1=Vocal / 2=Dance / 3=Visual (特化属性)
		troubleRest: 8, // トラブル率がこれを超えたら休む (%)
		staminaRest: 20, // 体力がこれ以下なら休む (%)
		auditionMinRate: 80, // オーディションを受ける最低成功率 (%)
		fanGoal: { 2: 20000, 3: 250000, 4: 1000000 }, // シーズン目標ファン数 (S4 は SP 換算上限の 100万まで狙う)
		auditionFanMin: { 2: 10000, 3: 50000, 4: 150000 }, // ファン増加がこれ未満のオーディションは受けず特化強化に行く (基準ちょうどは受ける)
		growthThreshold: 50, // 成長 pt 合計がこれ以上溜まったら成長画面で割り振る
		allocateGrowth: true,
		valueTargets: { spec: 1000, other: 700, mental: 500 }, // 成長の基準値: 現在値がこれ以上では pt 温存ルールが働く (値・上限の制限ではない)
		reservePt: 200, // 基準値以上の属性は、その pt 残量がこれ未満になったら強化をやめる
	};

	/** @type {ScStepState} */
	const S = {
		running: false,
		loopGen: 0,
		startedAt: 0,
		ticks: 0,
		log: [],
		stopReason: '',
	};

	const now = () => Date.now();
	const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
	function ts() {
		const d = new Date();
		return [d.getHours(), d.getMinutes(), d.getSeconds()].map((v) => String(v).padStart(2, '0')).join(':');
	}
	const console = window.__scProbe.getConsole();
	// blog の出力先は呼ぶたびに取り直す。起動時 (document-start) に捕捉した
	// console はドライバの console イベントに届かない (2026-11-24 実機確認)
	function liveConsole() {
		try { return window.__scProbe.getConsole(); } catch (e) { return console; }
	}
	function blog(msg) {
		const line = { t: ts(), msg: String(msg) };
		S.log.push(line);
		if (S.log.length > 300) S.log.splice(0, S.log.length - 300);
		liveConsole().log('[sc-step] ' + line.msg);
		// HLUI がある時は log セクションにも積む
		try { if (hluiTab) hluiTab.pushUi([{ text: line.t + ' ' + line.msg, tag: 'p' }], 'log'); } catch (e) { /* noop */ }
		renderBadge();
	}
	function probe() {
		const p = window.__scProbe;
		if (!p) throw new Error('__scProbe がありません');
		return p;
	}
	function snapNow() {
		try { return probe().snapshotWithTree(); } catch (e) { return null; }
	}

	// ------------------------------------------------------------ 状態読み取り

	const PHASES = ['エントリー', 'ノービス', 'ミドル', 'エキスパート', 'エキシビション'];
	const FACILITY_NAMES = ['vocalLesson', 'danceLesson', 'visualLesson', 'radioWork', 'talkWork', 'magazineWork'];
	const PT_TYPES = ['vocal', 'dance', 'visual', 'mental', 'unity']; // 歌唱力/安定感/表現力/集中力/団結力
	const num = (t) => {
		if (t == null) return null;
		const v = parseInt(String(t).replace(/[,，]/g, ''), 10);
		return Number.isNaN(v) ? null : v;
	};

	/**
	 * STEP のスナップショットから状態を読む (例外を投げない)。
	 * @param {ScSnapshot} snap
	 * @returns {ScStepSnapshotState}
	 */
	function stepState(snap) {
		/** @type {ScStepSnapshotState} */
		const st = {
			screen: null, season: null, phase: null, weeksLeft: null,
			fans: null, staminaPct: null, affectionLv: null, affectionNext: null,
			facilities: [], selectedSlot: null, troubleRate: null, growthPts: null,
			audition: null, growth: null, sp: null,
		};
		if (!snap) return st;
		const texts = snap.texts || [];
		const images = snap.images || [];
		const buttons = snap.buttons || [];
		const hasBtn = (name) => buttons.some((b) => b && b.name === name);
		const hasImg = (file) => images.some((i) => i && i.file === file);
		const textNear = (x, y, dx, dy) => {
			let best = null, bd = 1e9;
			for (const t of texts) {
				if (!t.center) continue;
				const d = Math.abs(t.center.x - x) + Math.abs(t.center.y - y);
				if (Math.abs(t.center.x - x) <= dx && Math.abs(t.center.y - y) <= dy && d < bd) { bd = d; best = t; }
			}
			return best;
		};

		// ヘッダー (シーズン / フェイズ / 残り週 / ファン / 体力 / 親愛度)
		for (const t of texts) {
			const m = /^シーズン\s*(\d)$/.exec(t.text || '');
			if (m && t.center && t.center.y < 40) st.season = parseInt(m[1], 10);
		}
		for (const t of texts) {
			if (t.center && t.center.y < 70 && PHASES.includes(t.text)) st.phase = t.text;
		}
		// 残り週: ヘッダーの数字画像 text_week_N.png
		for (const img of images) {
			const m = /^text_week_(\d+)\.png$/.exec((img && img.file) || '');
			if (m) { st.weeksLeft = parseInt(m[1], 10); break; }
		}
		// ファン数: 総ファン人数の値 (ヘッダー右寄り、人物アイコン付近)
		{
			const t = textNear(789, 45, 60, 18);
			if (t && /[0-9]/.test(t.text)) st.fans = num(t.text);
		}
		// 体力ゲージ: produce_stamina_gauge.png の幅 / stamina_gauge_base.png の幅
		{
			const g = images.find((i) => i && i.file === 'produce_stamina_gauge.png' && i.bounds);
			const b = images.find((i) => i && i.file === 'stamina_gauge_base.png' && i.bounds);
			if (g && b && b.bounds.width > 0) st.staminaPct = Math.round((g.bounds.width / b.bounds.width) * 1000) / 10;
		}
		// 親愛度: 'Lv.N' テキスト (ヘッダー右端) と 'あと N'
		for (const t of texts) {
			const m = /^Lv\.(\d+)$/.exec(t.text || '');
			if (m && t.center && t.center.x > 1000 && t.center.y < 70) st.affectionLv = parseInt(m[1], 10);
		}

		// 画面判定
		if (hasImg('audition_carousel_content_base_audition.png') || hasImg('audition_carousel_content_base_live.png')) {
			st.screen = 'audition';
		} else if (images.some((i) => i && /^action_table_action_button_\d\.png$/.test(i.file || ''))) {
			st.screen = 'schedule';
		} else if (buttons.some((b) => b && b.name === 'plusButton') && texts.some((t) => /＋10$/.test(t.text || ''))) {
			st.screen = 'growth';
		} else if (hasBtn('btnGrowth')) {
			st.screen = 'home';
		}

		if (st.screen === 'schedule') {
			// 施設カード: action_table_action_button_N.png (N=1..6) が並ぶ
			const cards = [];
			for (const img of images) {
				const m = /^action_table_action_button_(\d)\.png$/.exec((img && img.file) || '');
				if (m && img.center) cards.push({ slot: parseInt(m[1], 10), center: img.center });
			}
			cards.sort((a, b) => a.slot - b.slot);
			st.facilities = cards.map((c) => {
				// 施設 Lv: そのカード付近の action_table_place_level_N.png
				let lv = null;
				for (const img of images) {
					const m = /^action_table_place_level_(\d+)\.png$/.exec((img && img.file) || '');
					if (m && img.center && Math.abs(img.center.x - c.center.x) < 80 && img.center.y < c.center.y + 30) lv = parseInt(m[1], 10);
				}
				// サポート: カード下の icon_circle/NNN.png
				const supports = [];
				for (const img of images) {
					const m = /^images\/content\/characters\/icon_circle\/(\d+)\.png$/.exec((img && img.file) || '');
					if (m && img.center && Math.abs(img.center.x - c.center.x) < 75 && img.center.y > c.center.y + 40 && img.center.y < c.center.y + 130) supports.push(parseInt(m[1], 10));
				}
				return { slot: c.slot, name: FACILITY_NAMES[c.slot - 1] || null, lv, center: c.center, supports };
			});
			// 選択中: action_table_action_button_decision_label.png の x から slot を引く
			const dl = images.find((i) => i && i.file === 'action_table_action_button_decision_label.png' && i.center);
			if (dl) {
				let best = null, bd = 1e9;
				for (const f of st.facilities) { const d = Math.abs(f.center.x - dl.center.x); if (d < bd) { bd = d; best = f; } }
				if (best) st.selectedSlot = best.slot;
			}
			// トラブル率: trouble_rate_base.png 付近の数字 %
			const tb = images.find((i) => i && i.file === 'trouble_rate_base.png' && i.center);
			if (tb) {
				const t = textNear(tb.center.x, tb.center.y + 40, 60, 45);
				if (t) st.troubleRate = num(t.text);
			}
			// 成長 pt 保有 (画面下部の pt 一覧: y 350-375 の 5 数値 + ファン)
			const row = texts.filter((t) => t.center && t.center.y > 345 && t.center.y < 380 && /^[0-9][0-9,]*$/.test(t.text || ''))
				.sort((a, b) => a.center.x - b.center.x);
			if (row.length >= 5) st.growthPts = row.slice(0, 5).map((t) => num(t.text));
		}

		if (st.screen === 'audition') {
			// 主候補: カルーセル土台の中心に最も近い content_base カード。
			// スクロール中は隣の候補カードも画面に出るため、成功率・ジャンル・
			// 難易度は主候補の範囲内から読む (画面全体から読むと別候補の
			// 成功率などを拾い、条件判定が混ざる)
			const baseImg = images.find((i) => i && /^audition_carousel_base_/.test(i.file || '') && i.center);
			const anchor = baseImg ? baseImg.center : { x: 568, y: 300 };
			let card = null, cardD = 1e9;
			for (const img of images) {
				if (!img || !/^audition_carousel_content_base_/.test(img.file || '') || !img.center) continue;
				const d = Math.abs(img.center.x - anchor.x) + Math.abs(img.center.y - anchor.y);
				if (d < cardD) { cardD = d; card = img; }
			}
			const inCard = (p) => {
				if (!card || !p) return true;
				const hw = (card.bounds ? card.bounds.width : 240) / 2 + 40;
				const hh = (card.bounds ? card.bounds.height : 300) / 2 + 40;
				return Math.abs(p.x - card.center.x) <= hw && Math.abs(p.y - card.center.y) <= hh;
			};
			const genreOf = (prefix, withinCard) => {
				const img = images.find((i) => i && (i.file || '').startsWith(prefix) && (!withinCard || inCard(i.center)));
				if (!img) return null;
				if (img.file.includes('vocal')) return 1;
				if (img.file.includes('dance')) return 2;
				if (img.file.includes('visual')) return 3;
				return null;
			};
			// 成功率: 主候補の範囲内にある '％' のうちカード中心に最も近いものの左の数字
			let rate = null;
			{
				let pct = null, pd = 1e9;
				for (const t of texts) {
					if (t.text !== '％' || !t.center || !inCard(t.center)) continue;
					const d = card ? Math.abs(t.center.x - card.center.x) + Math.abs(t.center.y - card.center.y) : 0;
					if (d < pd) { pd = d; pct = t; }
				}
				if (pct) {
					const n = textNear(pct.center.x - 45, pct.center.y, 55, 12);
					if (n) rate = num(n.text);
				}
			}
			// ファン報酬: increase_fan_base.png 付近の +N
			let fansReward = null;
			const fb = images.find((i) => i && i.file === 'increase_fan_base.png' && i.center);
			if (fb) {
				const t = textNear(fb.center.x, fb.center.y, 70, 30);
				if (t) fansReward = num(t.text);
			}
			let difficulty = null;
			for (const img of images) {
				const m = /^audition_carousel_content_difficulty_base_(\d+)\.png$/.exec((img && img.file) || '');
				if (m && inCard(img.center)) { difficulty = parseInt(m[1], 10); break; }
			}
			// 出場条件 (ロック): ボタンの状態で判別する。条件を満たさない
			// 候補では decisionButton が非アクティブ (via に 'interactive'
			// が無い) になる。条件文の文字列には依存しない
			let locked = false;
			{
				const db = buttons.find((b) => b && b.name === 'decisionButton');
				if (db) locked = !(db.via || []).includes('interactive');
			}
			st.audition = {
				genre: genreOf('audition_carousel_content_genre_', true),
				favorableGenre: genreOf('audition_carousel_favorable_genre_', false),
				successRate: rate,
				fansReward,
				difficulty,
				isLive: hasImg('audition_carousel_content_base_live.png'),
				locked,
			};
		}

		if (st.screen === 'growth') {
			// pt 残高: y 50-70 の 5 数値 (x 昇順 = 歌唱力/安定感/表現力/集中力/団結力)
			const bal = texts.filter((t) => t.center && t.center.y > 45 && t.center.y < 75 && /^[0-9][0-9,]*$/.test(t.text || ''))
				.sort((a, b) => a.center.x - b.center.x);
			const pts = bal.length >= 5 ? bal.slice(0, 5).map((t) => num(t.text)) : null;
			// 行: 'Xxx＋10' / 'Xxx上限＋10' ラベルと、その行の plus/max ボタン・回数・コスト
			const rows = [];
			const labelRe = /^(Vocal|Dance|Visual|メンタル)(上限)?＋10$/;
			for (const t of texts) {
				const m = labelRe.exec(t.text || '');
				if (!m || !t.center) continue;
				const attrName = { Vocal: 'vocal', Dance: 'dance', Visual: 'visual', 'メンタル': 'mental' }[m[1]];
				const isCap = !!m[2];
				const colRight = t.center.x > 550;
				const btnY = t.center.y - 6;
				const findBtn = (name, bx) => {
					let best = null, bd = 1e9;
					for (const b of buttons) {
						if (!b || b.name !== name || !b.center) continue;
						const d = Math.abs(b.center.x - bx) + Math.abs(b.center.y - btnY);
						if (d < bd) { bd = d; best = b; }
					}
					return bd < 90 ? best : null;
				};
				const plus = findBtn('plusButton', colRight ? 992 : 476);
				const max = findBtn('maxButton', colRight ? 1032 : 516);
				// 回数: ラベル右の 'N回'
				let count = null;
				for (const t2 of texts) {
					const mm = /^(\d+)回$/.exec(t2.text || '');
					if (mm && t2.center && Math.abs(t2.center.y - t.center.y) < 12 && t2.center.x > t.center.x && t2.center.x < t.center.x + 330) count = parseInt(mm[1], 10);
				}
				// コスト: 次行 (y+40..55) の 5 値 ('-' は null)
				const costTexts = texts.filter((t2) => t2.center && t2.center.y > t.center.y + 30 && t2.center.y < t.center.y + 62)
					.sort((a, b) => a.center.x - b.center.x)
					.filter((t2) => Math.abs(t2.center.x - (colRight ? 635 : 119)) < 60 || true);
				const costs = [];
				const xs = colRight ? [635, 736, 830, 924, 1023] : [119, 220, 314, 408, 507];
				for (const x of xs) {
					// 最も近いテキストを取る: 最下段 (メンタル) 行のコスト帯は下部ステータスバーの
					// 現在値行と重なり、x 昇順の最初のヒットだとステータス値を拾ってしまう
					let ct = null, bd = 1e9;
					for (const t2 of costTexts) {
						const d = Math.abs(t2.center.x - x);
						if (d < bd) { bd = d; ct = t2; }
					}
					costs.push(ct && bd < 45 && ct.text !== '-' ? num(ct.text) : null);
				}
				rows.push({ attr: attrName, cap: isCap, label: t.text, count, costs, plusCenter: plus ? plus.center : null, maxCenter: max ? max.center : null });
			}
			// 現在ステータス (下部バー: 値 y 575-595 / 上限 y 590-615)
			const statXs = [214, 347, 478, 613];
			const pickRow = (y0, y1) => statXs.map((x) => texts.find((t) => t.center && Math.abs(t.center.x - x) < 25 && t.center.y > y0 && t.center.y < y1 && /^[0-9][0-9,]*$/.test(t.text || '')) || null);
			const vals = pickRow(570, 595);
			const caps = pickRow(595, 620);
			const stats = vals.every(Boolean) ? { vocal: num(vals[0].text), dance: num(vals[1].text), visual: num(vals[2].text), mental: num(vals[3].text) } : null;
			const capVals = caps.every(Boolean) ? { vocal: num(caps[0].text), dance: num(caps[1].text), visual: num(caps[2].text), mental: num(caps[3].text) } : null;
			const spT = texts.find((t) => t.center && t.center.x > 700 && t.center.x < 780 && t.center.y > 585 && /^[0-9][0-9,]*$/.test(t.text || ''));
			st.growth = { pts, rows, stats, caps: capVals };
			st.sp = spT ? num(spT.text) : null;
		}
		return st;
	}

	// ------------------------------------------------------------ 実行本体

	function texts0(snap) { return (snap && snap.texts || []).map((t) => (t && t.text) || ''); }

	class Step {
		constructor() {
			/** @type {ScStepSnapshotState | null} */
			this.state = null;
			this.restPending = false;
			this.actedKey = '';
			this.actTick = -99;
			this.growthKey = '';
			this.scanCount = 0;
			this.scanLowReward = false;
			this.scanSig = '';
			this.auditionSkipKey = '';
			this.staged = false;
		}
		weekKey(st) { return (st && st.season != null ? st.season : '?') + '-' + (st && st.weeksLeft != null ? st.weeksLeft : '?'); }
		fansNeeded(st) {
			if (!st || st.season == null || st.season < 2) return false;
			const goal = config.fanGoal[st.season];
			if (!goal || st.fans == null) return false;
			return st.fans < goal;
		}
		/** @param {ScSnapshot} snap */
		async tick(snap) {
			const st = stepState(snap);
			this.state = st;
			const key = this.weekKey(st);
			// プロデュース目標ダイアログ: 全文テキストは画像 (text_NNN) で texts に出ないため、
			// ダイアログ内の一覧タイトル (全角数字の「シーズン１」等) で検出する
			if ((snap.texts || []).some((t) => t && /^シーズン[１２３４]/.test(t.text || ''))) {
				try { await probe().tap({ x: 568, y: 569 }); } catch (e) { /* noop */ }
				this.homeActTick = -99; // 閉じた直後の tick でホーム行動をやり直せるようにする
				return true;
			}
			// ライブ挑戦確認ダイアログ (最終週の produceButton の後) は右ボタンで挑戦する
			// (ボタンは無名なので座標で押す。okButton/nextButton の汎用ダイアログは sc-auto が処理する)
			if ((snap.texts || []).some((t) => t && /挑戦確認$/.test(t.text || ''))) {
				try { await probe().tap({ x: 657, y: 566 }); } catch (e) { /* noop */ }
				blog('ライブ: 挑戦確認で挑戦する');
				return true;
			}
			// 休憩確認ダイアログ (btnRest の後) は OK で確定する
			if ((snap.texts || []).some((t) => t && t.text === '休憩確認')) {
				const okb = (snap.buttons || []).find((b) => b && b.texture && String(b.texture).startsWith('ok_button'));
				try { await probe().tap(okb && okb.center ? okb.center : { x: 657, y: 381 }); } catch (e) { /* noop */ }
				blog('休憩: 確認ダイアログで休む');
				return true;
			}
			// 成長確認ダイアログ (習得する→確認) が開いていたら確定する
			if ((snap.texts || []).some((t) => t && t.text === '成長確認')) {
				try { await probe().tap({ x: 657, y: 557 }); } catch (e) { /* noop */ }
				this.staged = false;
				blog('成長: 確認ダイアログで習得を確定');
				return true;
			}
			if (st.screen !== 'audition') { this.scanCount = 0; this.scanLowReward = false; this.scanSig = ''; }
			if (st.screen !== 'growth') this.staged = false;

			if (!st.screen) {
				// 初回チュートリアル (「〜について」N/M ページ) は閉じるボタンで閉じる
				const hasAbout = texts0(snap).some((t) => /について$/.test(t)) && texts0(snap).some((t) => /^\d+\/\d+$/.test(t));
				if (hasAbout) { try { await probe().tap({ x: 568, y: 557 }); } catch (e) { /* noop */ } return; }
				// コミュ/ダイアログ送り (fast-forward があれば併用)
				const names = new Set((snap.buttons || []).map((b) => b && b.name));
				if (names.has('fast4Button')) { try { await probe().tap('fast4Button'); } catch (e) { /* noop */ } return; }
				if (names.has('okButton')) { try { await probe().tap('okButton'); } catch (e) { /* noop */ } return; }
				// コミュ表示中 (テキストあり) なら右上タップで送る
				if ((snap.texts || []).length) { try { await probe().tap({ x: 1100, y: 30 }); } catch (e) { /* noop */ } }
				return;
			}
			if (st.screen === 'home') return this.homeAction(st, key);
			if (st.screen === 'schedule') return this.scheduleAction(st, key);
			if (st.screen === 'audition') return this.auditionAction(st, key);
			if (st.screen === 'growth') return this.growthAction(st, key);
			return false;
		}
		/** @param {ScStepSnapshotState} st */
		async homeAction(st, key) {
			if (this.actedKey === key && S.ticks - (this.homeActTick || -99) < 8) return false;
			this.homeActTick = S.ticks;
			if (this.restPending) {
				this.restPending = false;
				this.actedKey = key;
				blog('ホーム: お休みする');
				await probe().tap('btnRest');
				return true;
			}
			if (config.allocateGrowth && this.growthKey !== key) {
				this.growthKey = key;
				blog('ホーム: 成長画面で割り振りを確認');
				await probe().tap('btnGrowth');
				return true;
			}
			this.actedKey = key;
			blog('ホーム: プロデュースへ (シーズン' + st.season + ' 残り' + st.weeksLeft + '週)');
			await probe().tap('produceButton');
			return true;
		}
		/** @param {ScStepSnapshotState} st */
		async scheduleAction(st, key) {
			if (this.actedKey === 'sch:' + key) {
				// 決定タップが空振りすると週が進まないまま固まるため、30 tick (≈21秒)
				// 経っても同じ画面・同じ週なら actedKey を解除してやり直す
				if (S.ticks - (this.actTick || 0) < 30) return false;
				blog('スケジュール: 決定が反映されていない → 再試行する');
				this.actedKey = '';
			}
			if (st.troubleRate != null && st.troubleRate > config.troubleRest) {
				blog('スケジュール: トラブル率 ' + st.troubleRate + '% > ' + config.troubleRest + '% → 戻って休む');
				this.restPending = true;
				const back = (snapBackBtn());
				if (back) await probe().tap(back);
				return true;
			}
			if (st.staminaPct != null && st.staminaPct <= config.staminaRest) {
				blog('スケジュール: 体力 ' + st.staminaPct + '% → 戻って休む');
				this.restPending = true;
				const back = (snapBackBtn());
				if (back) await probe().tap(back);
				return true;
			}
			if (this.fansNeeded(st) && st.weeksLeft != null && st.weeksLeft > 1 && this.auditionSkipKey !== key) {
				blog('スケジュール: ファン不足 (' + st.fans + '/' + config.fanGoal[st.season] + ') → オーディションタブへ');
				await probe().tap({ x: 110, y: 425 });
				return true;
			}
			const specName = FACILITY_NAMES[config.mode - 1];
			const fac = st.facilities.find((f) => f.name === specName) || st.facilities[0];
			if (!fac) { blog('スケジュール: 施設が読めない'); return false; }
			if (st.selectedSlot === fac.slot) {
				this.actedKey = 'sch:' + key;
				this.actTick = S.ticks;
				blog('スケジュール: ' + fac.name + ' (Lv.' + fac.lv + ') を決定');
				await probe().tap('decisionButton');
				await sleepMs(2000); // 実行後の画面遷移を待つ
				return true;
			}
			blog('スケジュール: ' + fac.name + ' を選択');
			await probe().tap(fac.center);
			return true;
		}
		// スケジュール確認パネル (audition_up_list_base) が開いている間は
		// 裏のタップが一切効かない。scheduleControllButton はタブではなく
		// このパネルを開くボタンなので、戻る用途に叩くとパネルが開いて固まる
		schedulePanelOpen() {
			const imgs = (lastSnap && lastSnap.images) || [];
			return imgs.some((i) => i && i.file === 'audition_up_list_base.png');
		}
		async closeSchedulePanel() {
			const btn = (snapButtons()).find((b) => b && b.texture && b.texture.startsWith('close_icon_button_blue') && b.center);
			if (btn) await probe().tap(btn.center);
		}
		// オーディションタブからスケジュールへは左のレッスンタブで戻る
		// (sc-wing と同じ作法)
		async backToSchedule() {
			const tab = (snapButtons()).find((b) => b && b.texture && b.texture.startsWith('tab_2_on_lesson_work') && b.center);
			await probe().tap(tab ? tab.center : { x: 116, y: 197 });
		}
		/** @param {ScStepSnapshotState} st */
		async auditionAction(st, key) {
			if (this.schedulePanelOpen()) {
				blog('オーディション: スケジュール確認パネルを閉じる');
				await this.closeSchedulePanel();
				return true;
			}
			if (this.actedKey === 'sch:' + key) {
				// scheduleAction と同じ空振り対策
				if (S.ticks - (this.actTick || 0) < 30) return false;
				blog('オーディション: 決定が反映されていない → 再試行する');
				this.actedKey = '';
			}
			const a = st.audition;
			if (!a) return false;
			if (!this.fansNeeded(st) && !a.isLive) {
				blog('オーディション: ファン目標は達成済み → レッスンへ戻る');
				await this.backToSchedule();
				return true;
			}
			// ファン増加が基準未満のオーディションは受けない (ライブは対象外。
			// 基準ちょうどは受ける。ファン増加が読めない候補は従来通り
			// 成功率だけで判断する)
			const fanMin = config.auditionFanMin ? config.auditionFanMin[st.season] : null;
			const rewardLow = !a.isLive && fanMin != null && a.fansReward != null && a.fansReward < fanMin;
			if (!a.locked && !rewardLow && a.successRate != null && a.successRate >= config.auditionMinRate) {
				this.actedKey = 'sch:' + key;
				this.actTick = S.ticks;
				blog('オーディション: 成功率 ' + a.successRate + '% (ファン +' + a.fansReward + ') → 決定');
				await probe().tap('decisionButton');
				await sleepMs(2000);
				return true;
			}
			if (this.scanCount < 5) {
				const sig = [a.genre, a.difficulty, a.successRate, a.fansReward, a.locked ? 1 : 0].join('/');
				// ページ送りしても候補が変わらない場合は、それ以上候補が無い
				// ものとして走査を打ち切る。以前はヘッダー側の同名 arrowNext
				// (候補を送らない) を叩き続け、何もない場所をタップしていた
				const stuck = this.scanCount > 0 && this.scanSig === sig;
				if (!stuck) {
					this.scanCount++;
					this.scanSig = sig;
					if (a.locked) {
						blog('オーディション: 出場条件を満たしていない (ロック) → 次の候補へ (' + this.scanCount + ')');
					} else if (rewardLow) {
						this.scanLowReward = true;
						blog('オーディション: ファン +' + a.fansReward + ' が基準 ' + fanMin + ' 未満 → 次の候補へ (' + this.scanCount + ')');
					} else {
						blog('オーディション: 成功率 ' + a.successRate + '% が低い → 次の候補へ (' + this.scanCount + ')');
					}
					// カルーセルの次矢印は、カルーセル土台の中心より右で、
					// 土台の縦中心付近 (±70) にあるものだけ。同名ボタンは
					// ヘッダー (シーズンバー付近) にもあり、そちらは候補を
					// 送らない。実機の正規の矢印は (847,295) など土台中心の
					// 高さに出る
					const baseImg = ((lastSnap && lastSnap.images) || []).find((i) => i && /^audition_carousel_base_/.test(i.file || '') && i.center);
					const arrow = (snapButtons()).find((b) => {
						if (!b || b.name !== 'arrowNext' || !b.center) return false;
						if (baseImg) return b.center.x > baseImg.center.x && Math.abs(b.center.y - baseImg.center.y) <= 70;
						return b.center.x > 568 && b.center.y > 200 && b.center.y < 420;
					});
					if (arrow) { await probe().tap(arrow.center); return true; }
					if (!(snapButtons()).some((b) => b && b.name === 'arrowNext')) {
						// 矢印ボタン自体がスナップに出ていない画面では名前タップに
						// 委ねる (実機では見つからず reject され、打ち切りへ進む)
						try { await probe().tap('arrowNext'); return true; } catch (e) { /* 打ち切りへ */ }
					}
					blog('オーディション: 候補を送る矢印が無い → 走査を打ち切る');
				} else {
					blog('オーディション: ページ送りしても候補が変わらない → 走査を打ち切る');
				}
				this.scanCount = 5;
			}
			if (this.auditionSkipKey === key) {
				// この週の判断は済んでいて、タブ切り替えの反映待ち。
				// ログを繰り返さず、静かに戻るタップだけ続ける
				await this.backToSchedule();
				return true;
			}
			if (this.scanLowReward) {
				// 基準未満の候補しかなかった週は、スケジュールに戻っても
				// オーディションタブへは行かず特化強化する
				this.auditionSkipKey = key;
				this.scanLowReward = false;
				blog('オーディション: ファン増加が基準未満の候補のみ → 特化強化へ戻る');
			} else {
				// 条件を満たす候補がなかった週も同じ週に再入場しない
				// (候補は週内では変わらず、再走査は無限ループになる)
				this.auditionSkipKey = key;
				blog('オーディション: 条件を満たす候補なし → レッスンへ戻る');
			}
			await this.backToSchedule();
			return true;
		}
		/** @param {ScStepSnapshotState} st */
		async growthAction(st, key) {
			const g = st.growth;
			const back = (snapBackBtn());
			if (!g || !g.rows.length) { if (back) await probe().tap(back); return true; }
			// 自分で割り振り (ステージング) したら「習得する」で確認ダイアログを開く
			// (行の「N回」は適用後も残る累計表示なので、 pending 判定には使えない)
			if (this.staged) {
				const acq = (snapButtons()).find((b) => b && b.texture && b.texture.startsWith('acquire_button'));
				if (acq && acq.center) {
					blog('成長: 習得する (確認ダイアログへ)');
					await probe().tap(acq.center);
					return true;
				}
				this.staged = false;
			}
			const affordable = (row) => {
				if (!row || !g.pts) return false;
				return row.costs.every((c, i) => c == null || (g.pts[i] != null && g.pts[i] >= c));
			};
			// ロックステップ割り振り (値・上限に制限なし): 優先順は 特化 → その他
			// → メンタル。現在値 < 上限 → ステータス行を max で埋める / 現在値 >=
			// 上限 → 上限行とステータス行を交互に plus し、pt が続く限り上げる。
			// ただし現在値が基準値 (valueTargets) 以上では、その属性の pt 残量が
			// reservePt 未満になったら強化をやめる
			const spec = PT_TYPES[config.mode - 1];
			const order = [spec].concat(PT_TYPES.slice(0, 4).filter((a) => a !== spec));
			for (const attr of order) {
				const baseVal = attr === spec ? config.valueTargets.spec : (attr === 'mental' ? config.valueTargets.mental : config.valueTargets.other);
				const val = g.stats ? g.stats[attr] : null;
				const cap = g.caps ? g.caps[attr] : null;
				if (val == null || cap == null) continue;
				const ptIdx = PT_TYPES.indexOf(attr);
				const bal = g.pts ? g.pts[ptIdx] : null;
				if (val >= baseVal && bal != null && bal < config.reservePt) continue; // 基準値到達後は pt を温存
				const statRow = g.rows.find((r) => r.attr === attr && !r.cap);
				const capRow = g.rows.find((r) => r.attr === attr && r.cap);
				if (val < cap) {
					if (statRow && statRow.maxCenter && affordable(statRow)) {
						blog('成長: ' + statRow.label + ' を最大まで割り振る (' + val + '/' + cap + ')');
						await probe().tap(statRow.maxCenter);
						this.staged = true;
						return true;
					}
					continue;
				}
				if (capRow && capRow.plusCenter && affordable(capRow)) {
					// pt 残高は手元で差し引きながら、上限 → ステータスの順に交互タップ
					const rem = g.pts.slice();
					const canPay = (row) => row.costs.every((c, i) => c == null || (rem[i] != null && rem[i] >= c));
					const pay = (row) => { row.costs.forEach((c, i) => { if (c != null) rem[i] -= c; }); };
					let v = val, cp = cap, taps = 0;
					const reserved = () => v >= baseVal && rem[ptIdx] != null && rem[ptIdx] < config.reservePt;
					while (taps < 200 && canPay(capRow)) { // 200 は暴走防止の安全弁 (通常は pt 切れ / 温存ルールで先に止まる)
						if (reserved()) break;
						await probe().tap(capRow.plusCenter); pay(capRow); cp += 10; taps++;
						if (!statRow || !statRow.plusCenter || v >= cp || !canPay(statRow)) break;
						if (reserved()) break;
						await probe().tap(statRow.plusCenter); pay(statRow); v += 10; taps++;
					}
					if (!taps) continue;
					blog('成長: ' + capRow.label + ' / ' + (statRow ? statRow.label : '?') + ' を交互に (' + val + '/' + cap + ' → ' + v + '/' + cp + ')');
					this.staged = true;
					return true;
				}
			}
			blog('成長: 割り振れる pt がない → 戻る');
			if (back) await probe().tap(back);
			return true;
		}
	}

	/** @type {Step} */
	const step = new Step();

	// 直近スナップのボタンを引くための小さなキャッシュ (tick の snap を使う)
	let lastSnap = null;
	function snapButtons() { return (lastSnap && lastSnap.buttons) || []; }
	function snapBackBtn() {
		const bs = snapButtons().filter((x) => x && x.texture && x.texture.startsWith('back_button') && x.center);
		const b = bs.find((x) => x.center.x < 100) || bs[0];
		return b ? b.center : { x: 51, y: 589 };
	}

	// ------------------------------------------------------------ ループ

	async function loop(gen) {
		while (S.running && gen === S.loopGen) {
			await sleepMs(config.pollMs);
			if (!S.running || gen !== S.loopGen) break;
			if (config.maxMinutes > 0 && now() - S.startedAt > config.maxMinutes * 60000) {
				stop('時間上限 ' + config.maxMinutes + '分');
				break;
			}
			try {
				const snap = snapNow();
				if (snap) {
					lastSnap = snap;
					S.ticks++;
					await step.tick(snap);
				}
			} catch (e) {
				blog('tick エラー: ' + (e && e.message ? e.message : e));
			}
			hluiPublish(false);
		}
	}

	// ------------------------------------------------------------ HLUI

	function hluiApi() {
		const h = window.__scHLUI;
		return (h && typeof h.Tab === 'function') ? h : null;
	}
	let hluiTab = null;
	function hluiInit() {
		const h = hluiApi();
		if (!h) return;
		try {
			hluiTab = h.Tab('sc-step');
			// 最初に state / log の 2 セクションを作る (state は publish で
			// 中身を差し替え、log は blog が pushUi で積む)
			hluiTab.writeUi([
				{ section: [], id: 'state' },
				{ section: [], id: 'log' },
			]);
			hluiPublish(true);
		} catch (e) { hluiTab = null; }
	}
	function hluiPublish(force) {
		if (!hluiTab) return;
		try { if (hluiTab.state()) { hluiTab = null; return; } } catch (e) { hluiTab = null; return; }
		if (!force && S.ticks % 5 !== 0) return;
		const st = step.state;
		const last = S.log.length ? S.log[S.log.length - 1].msg : '';
		const lines = [
			{ text: 'sc-step', tag: 'h2' },
			{ text: '状態: ' + (S.running ? '実行中' : '停止') + ' / ticks ' + S.ticks + (S.stopReason ? ' / ' + S.stopReason : ''), tag: 'p', id: 'step-status' },
		];
		if (st && st.season != null) lines.push({ text: 'シーズン' + st.season + ' ' + (st.phase || '') + ' / 残り' + st.weeksLeft + '週 / ファン ' + st.fans, tag: 'p', id: 'step-produce' });
		if (st) lines.push({ text: '画面: ' + (st.screen || '-') + ' / 体力 ' + (st.staminaPct != null ? st.staminaPct + '%' : '-') + ' / トラブル率 ' + (st.troubleRate != null ? st.troubleRate + '%' : '-'), tag: 'p', id: 'step-params' });
		lines.push({ text: '最新ログ: ' + last, tag: 'p', id: 'step-log' });
		try { hluiTab.writeUi(lines, 'state'); } catch (e) { /* noop */ }
		// log セクションが長くなりすぎたら直近 300 件に切り詰める
		try {
			const logNode = (hluiTab.content || []).filter(function (n) { return n && n.id === 'log' && Array.isArray(n.section); })[0];
			if (logNode && logNode.section.length > 300) hluiTab.writeUi(logNode.section.slice(-300), 'log');
		} catch (e) { /* noop */ }
	}

	// ------------------------------------------------------------ 開始/停止

	// sc-auto (okButton/nextButton 送り・コミュ送り担当) を maxMinutes 指定で起動する。
	// 既に動いていれば、上限が短い場合にだけ延長する (auto は config.maxMinutes を毎 tick 読む)
	function ensureAuto() {
		const a = (typeof __scAuto !== 'undefined') ? __scAuto : null;
		if (!a || !a.config || typeof a.start !== 'function' || typeof a.status !== 'function') return;
		const want = config.autoMaxMinutes > 0 ? config.autoMaxMinutes : config.maxMinutes;
		try {
			if (!a.status().running) {
				a.config.maxMinutes = want;
				a.start();
				blog('sc-auto を起動 (maxMinutes=' + want + ')');
			} else if (a.config.maxMinutes < want) {
				a.config.maxMinutes = want;
				blog('sc-auto の maxMinutes を ' + want + ' に延長');
			}
		} catch (e) { /* noop */ }
	}

	function start(opts) {
		if (opts && typeof opts === 'object') {
			if (opts.mode === 1 || opts.mode === 2 || opts.mode === 3) config.mode = opts.mode;
			if (typeof opts.maxMinutes === 'number') config.maxMinutes = opts.maxMinutes;
		}
		if (S.running) return status();
		S.running = true;
		S.startedAt = now();
		S.ticks = 0;
		S.stopReason = '';
		step.actedKey = '';
		step.actTick = -99;
		hluiInit();
		blog('sc-step 開始 (mode=' + config.mode + ')');
		renderBadge();
		S.loopGen++;
		loop(S.loopGen);
		ensureAuto();
		return status();
	}
	function stop(reason) {
		if (!S.running) return status();
		S.running = false;
		S.loopGen++;
		S.stopReason = reason || '手動停止';
		blog('sc-step 停止: ' + S.stopReason);
		renderBadge();
		hluiPublish(true);
		return status();
	}
	function status() {
		return {
			version: VERSION,
			running: S.running,
			ticks: S.ticks,
			elapsedMin: S.startedAt ? Math.round((now() - S.startedAt) / 600) / 100 : 0,
			stopReason: S.stopReason,
			config: Object.assign({}, config),
			stepState: step.state,
			log: S.log.slice(),
		};
	}

	// ------------------------------------------------------------ バッジ

	const BADGE_ID = 'sc-step-badge';
	function renderBadge() {
		try {
			const doc = window.document;
			if (!doc || !doc.body) return;
			let el = doc.getElementById(BADGE_ID);
			if (!el) {
				el = doc.createElement('div');
				el.id = BADGE_ID;
				el.style.cssText = 'position:fixed;left:8px;bottom:90px;z-index:99999;background:rgba(20,20,30,.82);color:#fff;font:12px/1.5 sans-serif;padding:4px 8px;border-radius:6px;cursor:pointer;';
				el.addEventListener('click', () => { if (S.running) stop('バッジ'); });
				doc.body.appendChild(el);
			}
			el.textContent = '👣 scStep ' + (S.running ? '実行中 ticks=' + S.ticks + ' (クリックで停止)' : '停止中');
		} catch (e) { /* noop */ }
	}
	window.document.addEventListener('keydown', (ev) => {
		if (ev.key === 'Escape' && S.running) { stop('Esc'); return; }
		if (ev.altKey && ev.shiftKey && (ev.key === 'S' || ev.key === 's')) {
			if (S.running) stop('Alt+Shift+S'); else start();
		}
	});
	renderBadge();

	window.__scStep = {
		version: VERSION,
		config,
		start,
		stop,
		status,
		stepState: (snap) => stepState(snap || snapNow()),
		step,
	};
	if (window.__scProbe) window.__scProbe.__scStep = window.__scStep;
})();
