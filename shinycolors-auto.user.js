// ==UserScript==
// @name         sc-auto (ShinyColors auto battle via __scProbe,__scBattle) [template]
// @namespace    local.sc-auto
// @version      0.1.0
// @description  __scProbe を使ってシャニマスをauto操作
// @match        https://shinycolors.enza.fun/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

/// <reference path="./sc-probe.d.ts" />
/// <reference path="./sc-battle.d.ts" />
/// <reference path="./sc-db.d.ts" />
/// <reference path="./sc-auto.d.ts" />
/// <reference path="./sc-wing.d.ts" />

(function () {
	'use strict';
	if (typeof unsafeWindow === "object") {
		var window = unsafeWindow;
	} else {
		var window = globalThis.window;
	}
	__scProbe.contexts = [
		{
			name: "battle",
			conditions: [{ button: "passiveSkillListBase" }],
			priority: -1
		},
		{
			name: "okneed",
			conditions: [{ image: "ok_button.png" }],
			priority: -1
		},
		{
			name: "closeneed",
			conditions: [{ image: "close_button.png" }],
			priority: -1
		},
		{
			name: "nextneed",
			conditions: [{ image: "next_button.png" }],
			priority: -1
		},
		{
			name: "home",
			conditions: [{ path: "/home" }],
			priority: 0
		},
		{
			name: "home_login_req",
			conditions: [{ hasContext: "home" }, { button: "pfLoginButton" }],
			priority: 1
		},
		{
			name: "present",
			conditions: [{ path: "/present" }],
			priority: 0
		},
		{
			name: "shop",
			conditions: [{ path: "/shop" }],
			priority: 0
		},
		{
			name: "fesTop",
			conditions: [{ path: "/fesTop" }],
			priority: 0
		},
		{
			name: "fesConcert",
			conditions: [{ path: "/fesConcert" }],
			priority: 0
		},
		{
			name: "gasha",
			conditions: [{ path: "/gasha" }],
			priority: 0
		},
		{
			name: "produceReady",
			conditions: [{ path: "/produceReady" }],
			priority: 0
		},
		{
			name: "produceReady-unit",
			conditions: [{ hasContext: "produceReady" }, { textUnder: ["(render-hook root)/0/0/0/0/2/0/0", "ユニット編成"] }],
			priority: 1
		},
		{
			name: "produceReady-select",
			conditions: [{ hasContext: "produceReady" }, { textUnder: ["(render-hook root)/0/0/0/0/2/0/0", "プロデュース選択"] }],
			priority: 1
		},
		{
			name: "produce",
			conditions: [{ path: "/produce" }],
			priority: 0
		},
		{
			name: "produce-talk",
			conditions: [{ path: "/produce" }, { or: [{ image: "images/event/text_frame/00" }, { button: "fast4Button" }, { textUnder: ["(render-hook root)/0/0/0/0/6/1/2"] }] }],
			priority: 1
		},
		{
			name: "produce-talk-vovida3",
			conditions: [{ hasContext: "produce-talk" }, { image: "icon_status_l_vocal.png" }],
			priority: 2
		},
		{
			name: "produce-talk-perfect3",
			conditions: [{ hasContext: "produce-talk" }, { image: "icon_nav_perfect.png" }],
			priority: 2
		},
		{
			name: "produce-talk-tension3",
			conditions: [{ hasContext: "produce-talk" }, { image: "icon_tension_5.png" }],
			priority: 2
		},
		{
			name: "produce-talk-promise2",
			conditions: [{ hasContext: "produce-talk" }, { textUnder: ["(render-hook root)/0/0/0/0/6/1/1/0", "ごめん"] }],
			priority: 2
		},
		{
			name: "produce-talk-interview",
			conditions: [{ hasContext: "produce-talk" }, { text: "取材を受けない" }],
			priority: 2
		},
		{
			name: "produce-talk-select3",
			conditions: [{ hasContext: "produce-talk" }, { image: "images/event/select_frame/003.png" }, { image: "images/event/select_frame/002.png" }, { image: "images/event/select_frame/001.png" }],
			priority: 2
		},
		{
			name: "produce-home",
			conditions: [{ hasContext: "produce" }, { textUnder: ["(render-hook root)/0/0/0/0/0/2/22/3", "プロデュース"] }],
			priority: 2
		},
		{
			name: "produce-battle",
			conditions: [{ hasContext: "produce-talk" }, { hasContext: "battle" }],
			priority: 2
		},
		{
			name: "produce-schedule",
			conditions: [{ hasContext: "produce" }, { image: "action_table_action_button_1_no_gauge.png" }],
			priority: 2
		},
		{
			name: "produce-audition",
			conditions: [{ hasContext: "produce" }, { image: "action_select_base_audition.png" }],
			priority: 2
		},
		{
			name: "produce-skillboard",
			conditions: [{ hasContext: "produce" }, { image: "skill_panel_base.png" }],
			priority: 3
		}
	]

	const VERSION = '0.1.0';

	/** @type {ScAutoConfig} */
	const config = {
		pollMs: 700,     // snapshot を取る間隔
		maxMinutes: 30,  // ハードリミット (分)。過ぎたら自動停止
		battleStopMissTicks: 15, // バトル文脈がこの tick 数だけ連続で外れたら終了とみなす (発動アニメ中の一時的な文脈外れで stop しないため)
		// ---- プロデュース自動化は sc-wing 側 (config も分離)
		talkDb: true,    // 秘密のメモ帳なし: __scDB を引いて選択肢を自動選択する
	};

	/** @type {ScAutoState} */
	const S = {
		running: false,
		loopGen: 0,      // ループ世代 (start/stop で増やし、古いループを終了させる)
		startedAt: 0,
		ticks: 0,
		battleMiss: 0,   // バトル文脈が連続で外れた tick 数 (終了判定の遅延用)
		log: [],         // {at, msg} 直近100件
		stopReason: null,
		tickFns: new Map(), // onTick フック (name -> fn、登録順に実行)
	};

	function now() { return Date.now(); }
	function sleepMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
	function ts() { return new Date().toTimeString().slice(0, 8); }
	const console = __scProbe.getConsole();
	// blog の出力先は呼ぶたびに取り直す。起動時 (document-start) に捕捉した
	// console はドライバの console イベントに届かない (2026-11-24 実機確認)
	function liveConsole() {
		try { return __scProbe.getConsole(); } catch (e) { return console; }
	}
	function blog(msg) {
		const at = ts();
		S.log.push({ at: at, msg: msg });
		if (S.log.length > 100) S.log.shift();
		try { liveConsole().log('[sc-auto]', msg); } catch (e) { /* noop */ }
		// HLUI がある時は log セクションにも積む
		try { if (hluiTab) hluiTab.pushUi([{ text: at + ' ' + msg, tag: 'p' }], 'log'); } catch (e) { /* noop */ }
		renderBadge();
	}

	function probe() {
		const p = window.__scProbe;
		return (p && typeof p.snapshot === 'function' &&
			typeof p.tap === 'function') ? p : null;
	}

	// プロデュース自動化は sc-wing (shinycolors-wing.user.js) に分離した。
	// 読み込まれていれば、その Produce インスタンスを返す (無ければ null)。
	function wingProduce() {
		try {
			const w = window.__scWing;
			return (w && w.produce) || null;
		} catch (e) { return null; }
	}

	// 特化 (mode) は sc-wing の config.mode が正。vovida3 の選択肢判断
	// (アイコン / talkDb 共通) で使う。wing が無い・mode が 0 等で
	// 決まらない場合は null を返し、呼び出し側はタップしない。
	function wingMode() {
		try {
			const w = window.__scWing;
			const m = (w && w.config) ? w.config.mode : null;
			return (m === 1 || m === 2 || m === 3) ? m : null;
		} catch (e) { return null; }
	}

	// ------------------------------------------------------------ 選択肢 DB
	// 選択肢の効果アイコンは秘密のメモ帳を使ったときだけ出る。アイテムなしでも
	// 自動選択できるよう、画面の選択肢テキストを __scDB (shinycolors-db) と
	// 照合して効果を引き、方針に合う選択肢をタップする。
	// 照合はテキスト集合 (順不同): ゲーム内の並びは wiki の表と違うことがある。
	// 正規化: 空白除去 / 全角英数→半角 / －→ー (ゲーム表記と wiki 表記の差を吸収)。
	// 既知の限界: 同じ選択肢テキスト集合で効果だけ違うイベントが 1 組だけあり
	// (恋鐘の vovida3)、そこはテキストだけでは判別できない。
	/** 秘密のメモ帳なしで選択肢を選ぶための DB 引き (型は sc-auto.d.ts) */
	class TalkDb {
		constructor() {
			/** @type {Map<string, ScDBEvent> | null} */
			this.index = null; // 正規化キー -> イベント (初回利用時に構築)
		}
		/**
		 * @param {string} s
		 * @returns {string}
		 */
		norm(s) {
			return String(s || '')
				.replace(/\s+/g, '')
				.replace(/－/g, 'ー')
				.replace(/[！-～]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
		}
		/**
		 * @param {string[]} texts
		 * @returns {string}
		 */
		key(texts) {
			return texts.map((t) => this.norm(t)).sort().join('\n');
		}
		/** @returns {Map<string, ScDBEvent> | null} */
		events() {
			const db = window.__scDB;
			if (!db || !Array.isArray(db.events)) return null;
			if (!this.index) {
				this.index = new Map();
				for (let i = 0; i < db.events.length; i++) {
					const ev = db.events[i];
					this.index.set(this.key(ev.choices.map(function (c) { return c.text; })), ev);
				}
			}
			return this.index;
		}
		// 画面スナップショットから選択肢を取り出す (select_frame のボタン)
		/**
		 * @param {ScSnapshot} snap
		 * @returns {ScTalkChoice[]}
		 */
		choices(snap) {
			const out = [];
			const btns = (snap && snap.buttons) || [];
			for (let i = 0; i < btns.length; i++) {
				const b = btns[i];
				if (b.texture && b.texture.indexOf('images/event/select_frame/') === 0 &&
					b.labels && b.labels.length && b.center) {
					out.push({ text: b.labels[0], center: b.center });
				}
			}
			return out;
		}
		// イベントと画面の選択肢から、タップすべき選択肢の index を返す (決められなければ -1)
		//   perfect3: パーフェクト > グッド > ノーマル
		//   tension3: + > 0 > -
		//   vovida3: 特化 (sc-wing の config.mode) の伸びを最優先、同点なら 5 項目の合計
		/**
		 * @param {ScDBEvent} ev
		 * @param {ScTalkChoice[]} choices
		 * @returns {number} 選ぶ選択肢のインデックス。選べなければ -1
		 */
		pick(ev, choices) {
			const scored = choices.map((c, i) => {
				let hit = null;
				for (let j = 0; j < ev.choices.length; j++) {
					if (this.norm(ev.choices[j].text) === this.norm(c.text)) { hit = ev.choices[j]; break; }
				}
				return { i: i, effect: hit ? hit.effect : null };
			});
			if (scored.some(function (s) { return !s.effect; })) return -1;
			// vovida3 は特化 (sc-wing の mode) が決まらなければ選ばない
			let specAttr = null;
			if (ev.type !== 'perfect3' && ev.type !== 'tension3') {
				const wm = wingMode();
				if (!wm) return -1;
				specAttr = ['vo', 'da', 'vi'][wm - 1];
			}
			const rank = function (s) {
				if (ev.type === 'perfect3') return { 'パーフェクト': 2, 'グッド': 1, 'ノーマル': 0 }[s.effect] || 0;
				if (ev.type === 'tension3') return { '+': 2, '0': 1, '-': 0 }[s.effect] || 0;
				const e = s.effect;
				return e[specAttr] * 1000 + e.vo + e.da + e.vi + e.mental + e.sp;
			};
			scored.sort(function (a, b) { return rank(b) - rank(a) || a.i - b.i; });
			return scored[0].i;
		}
		// DB 照合で選択肢をタップする。タップしたら true
		/**
		 * @param {ScSnapshot} snap
		 * @returns {Promise<boolean>}
		 */
		async choose(snap) {
			const index = this.events();
			if (!index) return false;
			const choices = this.choices(snap);
			if (choices.length !== 3) return false;
			const ev = index.get(this.key(choices.map(function (c) { return c.text; })));
			if (!ev) {
				blog('talkDb: DB未ヒット ' + choices.map((c) => this.norm(c.text)).join(' / '));
				return false;
			}
			const pick = this.pick(ev, choices);
			if (pick < 0) return false;
			blog('talkDb: ' + ev.type + ' → 選択肢' + (pick + 1) + '「' + this.norm(choices[pick].text) + '」');
			await __scProbe.tap(choices[pick].center);
			return true;
		}
	}
	/** @type {TalkDb} */
	const talkDb = new TalkDb();

	// プロデュース関連 (produceState / 定数 / 自動化) は Produce クラスに集約した (ファイル後半)。
	// __scAuto.produceState は従来どおり公開している。

	// ------------------------------------------------------------ メインループ
	// pollMs ごとに呼ばれる。引数 snap は __scProbe.snapshotWithTree() の結果:
	//   snap.buttons / snap.candidates  {name, id, path, labels, texture, center, bounds}
	//   snap.texts                      {text, path, center, bounds}
	//   snap.images                     {file, key, path, center, bounds}
	//   snap.coordinate.logical         {width, height} 論理座標系
	//   snap.tree                       シリアライズ済みツリー (ルートノード)。
	//                                   各ノードは {path, ctor, name?, text?,
	//                                   texture?, events?, bounds?, global?,
	//                                   visible?, children?} を持つ
	// 押すときは __scProbe.tap(ボタン名 or {x, y}) が Promise を返す。
	async function tick(snap) {
		if (__scProbe.evalConditions([{ hasContext: "home_login_req" }], snap)) {
			await __scProbe.run([{ tap: "closeButton" }])
		}
		if (__scProbe.evalConditions([{ hasContext: 'produce-talk' }], snap)) {
			if (__scProbe.evalConditions([{ image: "fast_button_4_off.png" }])) await __scProbe.run([{ tapImage: "fast_button_4_off.png" }])
			if (__scProbe.evalConditions([{ hasContext: "produce-talk-interview" }])) await __scProbe.run([{ tapText: "取材を受けない" }]) // 取材は受けない (約束の判断は sc-wing の tick 側)
			else if (__scProbe.evalConditions([{ hasContext: "produce-talk-vovida3" }])) { const wm = wingMode(); if (wm) await __scProbe.run([{ tapImage: "icon_status_l_" + ['vocal', 'dance', 'visual'][wm - 1] + ".png" }]); } // 特化は sc-wing の mode。決まらなければタップしない
			else if (__scProbe.evalConditions([{ hasContext: "produce-talk-perfect3" }])) await __scProbe.run([{ tapImage: "icon_nav_perfect.png" }])
			else if (__scProbe.evalConditions([{ hasContext: "produce-talk-tension3" }])) await __scProbe.run([{ tapImage: "icon_tension_5.png" }])
			else if (__scProbe.evalConditions([{ hasContext: "produce-talk-select3" }]) && config.talkDb) await talkDb.choose(snap); // アイコンなし (秘密のメモ帳未使用) は DB 照合
			await __scProbe.tap({ x: 1100, y: 30 });
		}
		if (__scProbe.evalConditions([{ hasContext: "okneed" }], snap) && !__scProbe.evalConditions([{ hasContext: "produceReady" }], snap)) {
			await __scProbe.run([{ tapImage: "ok_button.png" }])
		}
		if (__scProbe.evalConditions([{ hasContext: "nextneed" }], snap) && !__scProbe.evalConditions([{ hasContext: "produceReady" }], snap)) {
			await __scProbe.run([{ tapImage: "next_button.png" }])
		}
		if (__scProbe.evalConditions([{ hasContext: "closeneed" }], snap) && !__scProbe.evalConditions([{ hasContext: "produceReady" }], snap)) {
			// sc-battle が審査員詳細 (興味値) を取得中は、そのダイアログの
			// close_button を閉じると読みが失敗する (審査員詳細が全員 '?'
			// になる) ため閉じない
			const judgeBusy = typeof __scBattle !== 'undefined' && __scBattle.status().judgeBusy;
			if (!judgeBusy) await __scProbe.run([{ tapImage: "close_button.png" }])
		}
		// battle の開始/停止は遷移時だけ (毎 tick 呼ぶと start 側の
		// 「既に実行中です」ログが溜まるため)
		if (typeof __scBattle !== 'undefined') {
			const battleRunning = __scBattle.status().running;
			if (__scProbe.evalConditions([{ hasContext: "battle" }], snap)) {
				S.battleMiss = 0;
				if (!battleRunning) {
					// バトル側へ寄せる: gamemode は URL パスで分ける (/produce
					// ならオーディション 0、それ以外 (フェス / グレードフェス
					// /fesMatchConcert 等) は 1)。流行が分かっていれば trend
					// (審査員プラン用)。特化 (mode) は sc-wing の tick が代入
					if (__scBattle.config) {
						__scBattle.config.gamemode =
							(snap.scene && snap.scene.path) === '/produce' ? 0 : 1;
						const wp = wingProduce();
						if (wp && wp.state && wp.state.trend) {
							__scBattle.config.trend = wp.state.trend;
						}
						if (wp && wp.state && wp.state.status) {
							const pst = wp.state.status;
							__scBattle.config.stats = { vo: pst.vo, da: pst.da, vi: pst.vi };
						}
					}
					__scBattle.start()
				}
			} else if (battleRunning) {
				// スキル発動アニメ中は skillSelectLayer (/0/0/8) が隠れ、その子の
				// passiveSkillListBase がボタン一覧から消えて文脈が一時的に外れる。
				// ここで即 stop すると、復帰時の start でデッキ/審査員詳細の再取得が
				// 毎ターン走ってしまうため、文脈外れが続いた場合だけ終了とみなす。
				S.battleMiss++;
				if (S.battleMiss >= config.battleStopMissTicks) {
					S.battleMiss = 0;
					__scBattle.stop();
					// battle後の画面スキップ
					setTimeout(() => { __scProbe.tap({ x: 1, y: 500 }) }, 600);
					setTimeout(() => { __scProbe.tap({ x: 1, y: 500 }) }, 1200);
					setTimeout(() => { __scProbe.tap({ x: 1, y: 500 }) }, 1800);
					setTimeout(() => { __scProbe.tap({ x: 1, y: 500 }) }, 2400);
				}
			} else {
				S.battleMiss = 0;
			}
		}
	}

	// メインループ: 「pollMs 待つ → tick() を最後まで待つ」を while で
	// 繰り返す直列実行。tick() は Promise なので、処理が長引いても
	// 次の tick が重なることはない (旧 setInterval + busy 方式の置き換え)。
	async function loop(gen) {
		while (S.running && gen === S.loopGen) {
			await sleepMs(config.pollMs);
			if (!S.running || gen !== S.loopGen) break;
			try {
				const p = probe();
				if (!p) { stop('__scProbe が見つからない'); break; }
				if ((now() - S.startedAt) / 60000 >= config.maxMinutes) {
					stop('時間上限 ' + config.maxMinutes + '分'); break;
				}
				let snap = null;
				try {
					// ツリー付きで取る (古いプローブでは snapshot() にフォールバック)
					snap = typeof p.snapshotWithTree === 'function'
						? p.snapshotWithTree() : p.snapshot();
				} catch (e) { /* 遷移中は次 tick で */ }
				if (snap) {
					S.ticks++;
					await tick(snap);
					await runTickFns(snap);
					hluiPublish(false);
				}
			} catch (e) {
				blog('tick エラー: ' + (e && e.message ? e.message : e));
			}
			renderBadge();
		}
	}



	// ------------------------------------------------------------ tick フック
	// __scAuto.onTick(name, fn): 毎 tick、組み込み tick(snap) の後に
	// fn(snap, ticks) を登録順に呼ぶ。同じ name で登録し直すと関数を
	// 上書きする (登録順は最初の位置のまま)。Promise を返せば完了を待つ。
	// __scAuto.offTick(name): フックを削除する。
	/**
	 * @param {string} name
	 * @param {ScTickFn} fn
	 * @returns {boolean} 登録できたら true
	 */
	function onTick(name, fn) {
		if (typeof name !== 'string' || !name || typeof fn !== 'function') return false;
		S.tickFns.set(name, fn);
		return true;
	}
	/**
	 * @param {string} name
	 * @returns {boolean} 削除できたら true
	 */
	function offTick(name) {
		return S.tickFns.delete(name);
	}
	// フックを登録順に実行する。1 つの例外で残りのフックやループ自体は止めない。
	/**
	 * @param {ScSnapshot} snap
	 * @returns {Promise<void>}
	 */
	async function runTickFns(snap) {
		for (let entry of S.tickFns) {
			try { await entry[1](snap, S.ticks); }
			catch (e) { blog('onTick "' + entry[0] + '" で例外: ' + (e && e.message || e)); }
		}
	}

	// ------------------------------------------------------------ HLUI 連携
	// __scHLUI がある時だけ: start で sc-auto タブを開き、5 tick おきに
	// 現在の状態を writeUi で出す。無い環境では何もしない。
	// 構成は他 (sc-wing / sc-battle / sc-halo) と同じ state / log の
	// 2 セクション: state は publish で差し替え、log は blog が pushUi で積む。
	let hluiTab = null;
	function hluiApi() {
		try {
			if (typeof __scHLUI !== 'undefined' && __scHLUI) return __scHLUI;
			return window.__scHLUI || null;
		} catch (e) { return null; }
	}
	function hluiInit() {
		const h = hluiApi();
		if (!h) return;
		try {
			hluiTab = h.Tab('sc-auto');
			// 最初に state / log の 2 セクションを作る (state は publish で
			// 中身を差し替え、log は blog が pushUi で積む)
			hluiTab.writeUi([
				{ section: [], id: 'state' },
				{ section: [], id: 'log' },
			]);
			hluiPublish(true);
		} catch (e) { /* HLUI が無くても動く */ }
	}
	function hluiPublish(force) {
		if (!hluiTab) return;
		if (!force && S.ticks % 5 !== 0) return;
		try {
			if (hluiTab.state()) { hluiTab = null; return; }
			const wp = wingProduce();
			const st = wp ? wp.state : null;
			const lines = [
				{ text: 'sc-auto', tag: 'h2' },
				{ text: '状態: ' + (S.running ? '実行中' : '停止') + ' / ticks: ' + S.ticks, tag: 'p', id: 'auto-status' },
			];
			if (st) {
				lines.push({ text: 'シーズン: ' + (st.season != null ? st.season : '?') + ' / 残り ' + (st.weeksLeft != null ? st.weeksLeft : '?') + '週 / fans: ' + (st.fans != null ? st.fans : '?'), tag: 'p', id: 'auto-produce' });
				if (st.status) lines.push({ text: 'Vo ' + st.status.vo + ' / Da ' + st.status.da + ' / Vi ' + st.status.vi + ' / Me ' + st.status.me + ' / SP ' + st.status.sp, tag: 'p', id: 'auto-params' });
				lines.push({ text: 'トラブル率: ' + (st.troubleRate != null ? st.troubleRate : '?') + '%', tag: 'p', id: 'auto-trouble' });
			} else {
				lines.push({ text: 'produceState: 未取得', tag: 'p', id: 'auto-produce' });
			}
			const last = S.log.length ? S.log[S.log.length - 1] : null;
			lines.push({ text: '最新ログ: ' + (last ? last.at + ' ' + last.msg : 'なし'), tag: 'p', id: 'auto-log' });
			hluiTab.writeUi(lines, 'state');
			// log セクションが長くなりすぎたら直近 100 件に切り詰める
			const logNode = (hluiTab.content || []).filter(function (n) { return n && n.id === 'log' && Array.isArray(n.section); })[0];
			if (logNode && logNode.section.length > 100) hluiTab.writeUi(logNode.section.slice(-100), 'log');
		} catch (e) { /* noop */ }
	}

	// ------------------------------------------------------------ 開始 / 停止
	/**
	 * @param {Partial<ScAutoConfig>} [opts]
	 * @returns {ScAutoStatus}
	 */
	function start(opts) {
		if (S.running) { blog('既に実行中です'); return status(); }
		if (opts) {
			Object.keys(opts).forEach(function (k) {
				if (k in config) config[k] = opts[k];
			});
		}
		if (!probe()) {
			blog('エラー: __scProbe が見つかりません。プローブを先に入れてください');
			return status();
		}
		S.running = true;
		S.startedAt = now();
		S.ticks = 0;
		S.battleMiss = 0;
		S.stopReason = null;
		S.loopGen++;
		loop(S.loopGen);
		hluiInit();
		blog('開始 (雛形: 戦略は tick() に書いてください)');
		renderBadge();
		return status();
	}
	/**
	 * @param {string} [reason]
	 * @returns {ScAutoStatus}
	 */
	function stop(reason) {
		if (!S.running) return status();
		S.running = false;
		S.loopGen++; // 実行中のループを終了させる
		S.stopReason = reason || '手動停止';
		blog('停止: ' + S.stopReason + ' (ticks ' + S.ticks + ')');
		hluiPublish(true);
		renderBadge();
		return status();
	}
	/** @returns {ScAutoStatus} */
	function status() {
		const wp = wingProduce();
		return {
			version: VERSION,
			running: S.running,
			ticks: S.ticks,
			elapsedMin: S.startedAt
				? Math.round((now() - S.startedAt) / 600) / 100 : 0,
			stopReason: S.stopReason,
			tickFns: Array.from(S.tickFns.keys()),
			config: Object.assign({}, config),
			produceSnaps: wp ? Object.keys(wp.snaps).filter(function (k) { return !!wp.snaps[k]; }) : [],
			produceState: wp ? wp.state : null,
			skillTree: (wp && wp.skillTree) ? {
				panels: wp.skillTree.nodes.length,
				edges: Object.keys(wp.skillTree.edges).reduce(function (a, k) {
					return a + wp.skillTree.edges[k].length;
				}, 0) / 2,
			} : null,
			log: S.log.slice(-20),
		};
	}

	// ------------------------------------------------------------ バッジ UI
	let badge = null;
	function renderBadge() {
		try {
			if (!badge) {
				if (!document.body) return;
				badge = document.createElement('div');
				badge.id = 'sc-auto-badge';
				badge.style.cssText =
					'position:fixed;left:8px;bottom:35px;z-index:99999;cursor:pointer;' +
					'background:rgba(20,20,30,.85);color:#eee;border:1px solid #556;' +
					'border-radius:6px;padding:4px 8px;font:11px monospace';
				badge.addEventListener('click', function () {
					if (S.running) stop('バッジから停止');
				});
				document.body.appendChild(badge);
			}
			badge.textContent = '⚔ scAuto ' +
				(S.running ? '実行中 ticks=' + S.ticks : '停止') +
				(S.running ? ' (クリックで停止)' : ' (__scAuto.start())');
		} catch (e) { /* バッジは無くても動く */ }
	}
	document.addEventListener('keydown', function (ev) {
		if (ev.key === 'Escape' && S.running) { stop('Esc'); return; }
		if (ev.altKey && ev.shiftKey &&
			(ev.key === 'B' || ev.key === 'b')) {
			if (S.running) stop('Alt+Shift+B'); else start();
		}
	});

	/** @type {ScAutoApi} */
	window.__scAuto = {
		version: VERSION,
		config: config,
		start: start,
		stop: stop,
		status: status,
		onTick: onTick,
		offTick: offTick,
		produceState: function (snapOrSnaps) { const wp = wingProduce(); return wp ? wp.produceState(snapOrSnaps) : null; },
		get produce() { return wingProduce(); },
		talkDb: talkDb,
	};
	window.__scProbe.__scAuto = window.__scAuto;

	renderBadge();
})();
