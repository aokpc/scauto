// ==UserScript==
// @name         sc-fes
// @namespace    local.sc-fes
// @version      0.1.0
// @description  グレードフェスの自動周回 (fesTop → 難易度選択 → fesReady → 対戦 → 結果 → fesTop を繰り返す)。対戦中は sc-auto / sc-battle に任せる。sc-probe の後に読み込むこと。
// @match        https://shinycolors.enza.fun/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

/// <reference path="./sc-probe.d.ts" />
/// <reference path="./sc-fes.d.ts" />

(function () {
	'use strict';
	if (typeof window !== 'undefined' && window.__scFes) return;
	// unsafeWindow がある環境 (Tampermonkey) ではページ側 window を使う。
	// この代入は var の巻き上げに依存するため var のままにする (意図的)。
	if (typeof unsafeWindow !== 'undefined') { var window = unsafeWindow; } else { var window = globalThis.window; }

	const VERSION = '0.1.0';

	/** @type {ScFesConfig} */
	const config = {
		pollMs: 700,
		maxMinutes: 120,
		autoMaxMinutes: 0, // sc-auto 起動時の maxMinutes (0 = 自分の maxMinutes)
		difficulty: 'hard', // easy (×0.75) / normal (×1.00) / hard (×1.25)
		maxLoops: 0, // 0 = 参加権が尽きるまで
		battleStopMissTicks: 45, // 周回中は sc-auto の battle 停止判定を緩める (相手ターンの演出が長いため)
	};

	const DIFFICULTY = {
		easy: { file: 'difficulty_button_easy.png', mult: '0.75' },
		normal: { file: 'difficulty_button_normal.png', mult: '1.00' },
		hard: { file: 'difficulty_button_hard.png', mult: '1.25' },
	};

	/** @type {ScFesState} */
	const S = {
		running: false,
		loopGen: 0,
		startedAt: 0,
		ticks: 0,
		log: [],
		stopReason: '',
		prevMissTicks: null,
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
		liveConsole().log('[sc-fes] ' + line.msg);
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
	const num = (t) => {
		if (t == null) return null;
		const v = parseInt(String(t).replace(/[,，]/g, ''), 10);
		return Number.isNaN(v) ? null : v;
	};

	// ------------------------------------------------------------ 状態読み取り

	/**
	 * フェス関連画面のスナップショットから状態を読む (例外を投げない)。
	 * @param {ScSnapshot} snap
	 * @returns {ScFesSnapshotState}
	 */
	function fesState(snap) {
		/** @type {ScFesSnapshotState} */
		const st = { path: null, screen: 'other', tickets: null, score: null, inProgress: false };
		if (!snap) return st;
		st.path = (snap.scene && snap.scene.path) || null;
		const texts = (snap.texts || []).map((t) => (t && t.text) || '');
		const images = snap.images || [];
		const buttons = snap.buttons || [];
		const hasImg = (f) => images.some((i) => i && i.file === f);
		const hasBtn = (n) => buttons.some((b) => b && b.name === n);
		st.inProgress = texts.some((t) => t.indexOf('進行中のフェスがあります') >= 0);
		// フェス参加権: '15/20' のようなテキスト (fesTop / fesReady に出る)
		for (const t of texts) {
			const m = /^(\d+)\/20$/.exec(t);
			if (m) { st.tickets = parseInt(m[1], 10); break; }
		}
		for (const t of texts) {
			const m = /^([\d,]+)pt$/.exec(t);
			if (m) { st.score = num(m[1]); break; }
		}
		if (st.path === '/fesMatchConcert') st.screen = 'battle';
		else if (st.path === '/fesReady') st.screen = 'ready';
		else if (st.path === '/fesTop') {
			if (hasImg('difficulty_button_easy.png') || texts.some((t) => t.indexOf('難易度を選択してください') >= 0)) st.screen = 'difficulty';
			else if (hasBtn('fesMatchButton')) st.screen = 'menu';
			else if (hasBtn('fesStartButton')) st.screen = 'top';
		}
		return st;
	}

	// ------------------------------------------------------------ 実行本体

	class Fes {
		constructor() {
			/** @type {ScFesSnapshotState | null} */
			this.state = null;
			this.inMatch = false;
			this.loops = 0;
			this.cool = 0;
			this.wantStop = '';
		}
		/** @param {ScSnapshot} snap */
		async tick(snap) {
			const st = fesState(snap);
			this.state = st;
			if (this.cool > 0) { this.cool--; return; }
			// 他セッション (Mac 等) の進行中フェスには触らない
			if (st.inProgress) {
				this.wantStop = '進行中のフェスがあるため停止 (他セッションの対戦には触らない)';
				return;
			}
			if (st.screen === 'battle') {
				this.inMatch = true;
				return;
			}
			if (st.screen === 'ready') {
				// nextButton は「テンション決定」→「ライブ開始」の 2 段階。
				// tick ごとに 1 回だけ押し、間隔を空ける
				blog('フェスReady: 次へ (テンション決定 / ライブ開始)');
				await probe().tap('nextButton');
				this.cool = 3;
				return;
			}
			if (st.screen === 'difficulty') {
				await probe().run([{tap:"consumeMultipleTicketsButton"}]);
				const d = DIFFICULTY[config.difficulty] || DIFFICULTY.hard;
				const btn = (snap.buttons || []).find((b) => b && b.texture && b.texture.indexOf(d.file) >= 0 && b.center);
				if (!btn) { blog('フェス: 難易度ボタンが見つからない'); return; }
				blog('フェス: 難易度 ' + config.difficulty + ' (獲得スコア ×' + d.mult + ') を選択');
				await probe().tap(btn.center);
				this.cool = 2;
				return;
			}
			if (st.screen === 'menu') {
				blog('フェス: グレードフェスを選択');
				await probe().tap('fesMatchButton');
				this.cool = 2;
				return;
			}
			if (st.screen === 'top') {
				if (this.inMatch) {
					// 対戦を終えて fesTop に戻った = 1 周回完了
					this.inMatch = false;
					this.loops++;
					blog('フェス: ' + this.loops + ' 周回完了 (スコア ' + st.score + 'pt / 参加権 ' + st.tickets + ')');
					if (config.maxLoops > 0 && this.loops >= config.maxLoops) {
						this.wantStop = '周回数上限 ' + config.maxLoops + ' 回';
						return;
					}
				}
				if (st.tickets != null && st.tickets <= 0) {
					this.wantStop = 'フェス参加権が尽きた';
					return;
				}
				blog('フェス: 参加メニューを開く (参加権 ' + st.tickets + '/20)');
				await probe().tap('fesStartButton');
				this.cool = 2;
				return;
			}
			// 結果画面など、その他の画面は sc-auto の送りに任せる
		}
	}

	/** @type {Fes} */
	const fes = new Fes();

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
					S.ticks++;
					await fes.tick(snap);
					if (fes.wantStop) {
						const reason = fes.wantStop;
						fes.wantStop = '';
						stop(reason);
						break;
					}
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
			hluiTab = h.Tab('sc-fes');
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
		const st = fes.state;
		const last = S.log.length ? S.log[S.log.length - 1].msg : '';
		const lines = [
			{ text: 'sc-fes', tag: 'h2' },
			{ text: '状態: ' + (S.running ? '実行中' : '停止') + ' / ticks ' + S.ticks + ' / 周回 ' + fes.loops + (S.stopReason ? ' / ' + S.stopReason : ''), tag: 'p', id: 'fes-status' },
		];
		if (st) lines.push({ text: '画面: ' + st.screen + ' (' + (st.path || '-') + ') / 参加権 ' + (st.tickets != null ? st.tickets + '/20' : '-') + ' / スコア ' + (st.score != null ? st.score + 'pt' : '-'), tag: 'p', id: 'fes-params' });
		lines.push({ text: '最新ログ: ' + last, tag: 'p', id: 'fes-log' });
		try { hluiTab.writeUi(lines, 'state'); } catch (e) { /* noop */ }
		// log セクションが長くなりすぎたら直近 300 件に切り詰める
		try {
			const logNode = (hluiTab.content || []).filter(function (n) { return n && n.id === 'log' && Array.isArray(n.section); })[0];
			if (logNode && logNode.section.length > 300) hluiTab.writeUi(logNode.section.slice(-300), 'log');
		} catch (e) { /* noop */ }
	}

	// ------------------------------------------------------------ 開始/停止

	// sc-auto (battle の自動起動・結果画面送り担当) を maxMinutes 指定で起動する。
	// 既に動いていれば、上限が短い場合にだけ延長する (auto は config.maxMinutes を毎 tick 読む)。
	// あわせて周回中は battle 停止判定 (battleStopMissTicks) を緩める:
	// グレードフェスは相手ユニットのターン演出が長く、既定 15 tick (≈10秒) では
	// 対戦の途中で battle が停止→再開を繰り返してしまうため。停止時に元へ戻す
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
			if (typeof a.config.battleStopMissTicks === 'number' && a.config.battleStopMissTicks < config.battleStopMissTicks) {
				if (S.prevMissTicks == null) S.prevMissTicks = a.config.battleStopMissTicks;
				a.config.battleStopMissTicks = config.battleStopMissTicks;
				blog('sc-auto の battleStopMissTicks を ' + config.battleStopMissTicks + ' に緩和');
			}
		} catch (e) { /* noop */ }
	}
	function restoreAuto() {
		const a = (typeof __scAuto !== 'undefined') ? __scAuto : null;
		if (!a || !a.config || S.prevMissTicks == null) return;
		try { a.config.battleStopMissTicks = S.prevMissTicks; } catch (e) { /* noop */ }
		S.prevMissTicks = null;
	}

	function start(opts) {
		if (opts && typeof opts === 'object') {
			if (typeof opts.difficulty === 'string' && DIFFICULTY[opts.difficulty]) config.difficulty = opts.difficulty;
			if (typeof opts.maxLoops === 'number') config.maxLoops = opts.maxLoops;
			if (typeof opts.maxMinutes === 'number') config.maxMinutes = opts.maxMinutes;
		}
		if (S.running) return status();
		S.running = true;
		S.startedAt = now();
		S.ticks = 0;
		S.stopReason = '';
		fes.inMatch = false;
		fes.loops = 0;
		fes.cool = 0;
		fes.wantStop = '';
		hluiInit();
		blog('sc-fes 開始 (difficulty=' + config.difficulty + ' / maxLoops=' + (config.maxLoops || '無制限') + ')');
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
		restoreAuto();
		blog('sc-fes 停止: ' + S.stopReason + ' (周回 ' + fes.loops + ' 回)');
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
			fesState: fes.state,
			loops: fes.loops,
			log: S.log.slice(),
		};
	}

	// ------------------------------------------------------------ バッジ

	const BADGE_ID = 'sc-fes-badge';
	function renderBadge() {
		try {
			const doc = window.document;
			if (!doc || !doc.body) return;
			let el = doc.getElementById(BADGE_ID);
			if (!el) {
				el = doc.createElement('div');
				el.id = BADGE_ID;
				el.style.cssText = 'position:fixed;left:8px;bottom:117px;z-index:99999;background:rgba(20,20,30,.82);color:#fff;font:12px/1.5 sans-serif;padding:4px 8px;border-radius:6px;cursor:pointer;';
				el.addEventListener('click', () => { if (S.running) stop('バッジ'); });
				doc.body.appendChild(el);
			}
			el.textContent = '🎪 scFes ' + (S.running ? '実行中 ticks=' + S.ticks + ' 周回=' + fes.loops + ' (クリックで停止)' : '停止中');
		} catch (e) { /* noop */ }
	}
	window.document.addEventListener('keydown', (ev) => {
		if (ev.key === 'Escape' && S.running) { stop('Esc'); return; }
		if (ev.altKey && ev.shiftKey && (ev.key === 'F' || ev.key === 'f')) {
			if (S.running) stop('Alt+Shift+F'); else start();
		}
	});
	renderBadge();

	// startFes ツールが画面遷移 (location.assign = フルリロードで実行
	// コンテキストが消える) を挟んで起動するための受け渡し。合図があれば
	// フェス画面でのみ、ページが落ち着いてから自動で開始する
	try {
		const KEY = 'sc-fes-autostart';
		const raw = window.sessionStorage ? window.sessionStorage.getItem(KEY) : null;
		if (raw && /^\/(fesTop|fesReady|fesMatchConcert)/.test(window.location.pathname)) {
			window.sessionStorage.removeItem(KEY);
			const opts = JSON.parse(raw);
			setTimeout(() => { try { start(opts); } catch (e) { /* noop */ } }, 3000);
		}
	} catch (e) { /* noop */ }

	window.__scFes = {
		version: VERSION,
		config,
		start,
		stop,
		status,
		fesState: (snap) => fesState(snap || snapNow()),
		fes,
	};
	if (window.__scProbe) window.__scProbe.__scFes = window.__scFes;
})();
