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

	var VERSION = '0.1.0';

	/** @type {ScAutoConfig} */
	var config = {
		pollMs: 1000,     // snapshot を取る間隔
		maxMinutes: 30,  // ハードリミット (分)。過ぎたら自動停止
		battleStopMissTicks: 15, // バトル文脈がこの tick 数だけ連続で外れたら終了とみなす (発動アニメ中の一時的な文脈外れで stop しないため)
		// ---- プロデュース自動化 (W.I.N.G. フローチャート実行)
		produce: true,   // 有効 / 無効
		mode: 2,         // 特化型: 1 vocal / 2 dance / 3 visual (ユーザーが指定。sc-battle と合わせる)
		mentalTarget: { 1: 150, 2: 250, 3: 300, 4: 350 }, // メンタルがこれ未満ならラジオ
		modeTarget: { 1: 100, 2: 250, 3: 400, 4: 550 }, // 特化がこれ未満なら特化
		auditionMental: { 1: 150, 2: 250, 3: 300, 4: 350 }, // メンタルがこれ以下ならオーディションに行かない
		spTarget: 30,    // SP がこれ未満ならトーク
		audition: true,  // 特化が流行 1 位の週はオーディションへ
		trueEnd: false,  // True End 狙い: auditionPlan の週は条件なしでオーディションへ
		// 行くべきオデのリスト [{ season, week }] (week はシーズン内の週 1..8)。
		// 攻略情報 (Wiki TrueEnd攻略 / ぜおん氏チャート) からの既定値:
		// S2 は +1万を1回、S3 は +4万 (1〜2週) と +5万×2、S4 は +10万×2 と +5万×2。
		// 週指定がガイドに無いものは間隔を空けて配置した (編集可)。
		auditionPlan: [
			{ season: 2, week: 6 }, // +1万「夕方ワイドアイドル一番！」
			{ season: 3, week: 1 }, // +4万「SPOT LIGHTのせいにして…」
			{ season: 3, week: 4 }, // +5万「踊っていいとも？増刊号」
			{ season: 3, week: 7 }, // +5万「踊っていいとも？増刊号」
			{ season: 4, week: 2 }, // +10万「THE LEGEND」
			{ season: 4, week: 4 }, // +10万「THE LEGEND」
			{ season: 4, week: 6 }, // +5万「オールアイドル感謝FESTIVAL」
			{ season: 4, week: 7 }, // +5万「オールアイドル感謝FESTIVAL」
		],
		skill: true,     // SP が貯まったら振り返りでパネル取得
		skillSp: 50,     // 振り返りに行く SP の目安
		talkDb: true,    // 秘密のメモ帳なし: __scDB を引いて選択肢を自動選択する
	};

	/** @type {ScAutoState} */
	var S = {
		running: false,
		timer: null,
		busy: false,     // tick 処理中 (重なり防止)
		startedAt: 0,
		ticks: 0,
		battleMiss: 0,   // バトル文脈が連続で外れた tick 数 (終了判定の遅延用)
		log: [],         // {at, msg} 直近100件
		stopReason: null,
	};

	function now() { return Date.now(); }
	function sleepMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
	function ts() { return new Date().toTimeString().slice(0, 8); }
	var console = __scProbe.getConsole();
	function blog(msg) {
		S.log.push({ at: ts(), msg: msg });
		if (S.log.length > 100) S.log.shift();
		try { console.log('[sc-auto]', msg); } catch (e) { /* noop */ }
		renderBadge();
	}

	function probe() {
		var p = window.__scProbe;
		return (p && typeof p.snapshot === 'function' &&
			typeof p.tap === 'function') ? p : null;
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
			var db = window.__scDB;
			if (!db || !Array.isArray(db.events)) return null;
			if (!this.index) {
				this.index = new Map();
				for (var i = 0; i < db.events.length; i++) {
					var ev = db.events[i];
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
			var out = [];
			var btns = (snap && snap.buttons) || [];
			for (var i = 0; i < btns.length; i++) {
				var b = btns[i];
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
		//   vovida3: 特化 (config.mode) の伸びを最優先、同点なら 5 項目の合計
		/**
		 * @param {ScDBEvent} ev
		 * @param {ScTalkChoice[]} choices
		 * @returns {number} 選ぶ選択肢のインデックス。選べなければ -1
		 */
		pick(ev, choices) {
			var scored = choices.map((c, i) => {
				var hit = null;
				for (var j = 0; j < ev.choices.length; j++) {
					if (this.norm(ev.choices[j].text) === this.norm(c.text)) { hit = ev.choices[j]; break; }
				}
				return { i: i, effect: hit ? hit.effect : null };
			});
			if (scored.some(function (s) { return !s.effect; })) return -1;
			var rank = function (s) {
				if (ev.type === 'perfect3') return { 'パーフェクト': 2, 'グッド': 1, 'ノーマル': 0 }[s.effect] || 0;
				if (ev.type === 'tension3') return { '+': 2, '0': 1, '-': 0 }[s.effect] || 0;
				var attr = ['vo', 'da', 'vi'][config.mode - 1] || 'da';
				var e = s.effect;
				return e[attr] * 1000 + e.vo + e.da + e.vi + e.mental + e.sp;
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
			var index = this.events();
			if (!index) return false;
			var choices = this.choices(snap);
			if (choices.length !== 3) return false;
			var ev = index.get(this.key(choices.map(function (c) { return c.text; })));
			if (!ev) {
				blog('talkDb: DB未ヒット ' + choices.map((c) => this.norm(c.text)).join(' / '));
				return false;
			}
			var pick = this.pick(ev, choices);
			if (pick < 0) return false;
			blog('talkDb: ' + ev.type + ' → 選択肢' + (pick + 1) + '「' + this.norm(choices[pick].text) + '」');
			await __scProbe.tap(choices[pick].center);
			return true;
		}
	}
	/** @type {TalkDb} */
	var talkDb = new TalkDb();

	// ------------------------------------------------------------ claimAll ツール
	// プレゼント + ミッションの全回収を __scProbe.tools.claimAll として登録する。
	// flow の条件分岐では仕様を追いきれないため手続きとして実装した。
	// 使い方: __scProbe.run([{ tool: 'claimAll' }]) / __scAuto.claimAll()
	// 前提: ホーム画面から開始する。
	// 仕様メモ (実機確認 2026-11-19):
	//   プレゼント: btnAllReceive で一括受取 (1 回 100 件まで)。btnReceive 行が
	//     ある間だけ繰り返す。結果ダイアログは ok_button.png 系で閉じる。
	//   ミッション: タブは x=90 に daily 110 / weekly 186 / fes 262 / normal 338
	//     / special 414 / event 490。受取可能な行はボタン id 'tex:receive_button.png'
	//     で判定する (receive_button.png の画像自体は行の地として常駐するので不可)。
	//     一括ボタン allReceiveButton が無いタブは行ボタン自体をタップする。
	//   fes タブは仕様上受け取ることができないので対象外 (タブ自体を開かない)。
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
	/**
	 * プレゼント + ミッションの一括受取 (__scProbe.tools.claimAll)。
	 * fes ミッションは仕様上受け取れないため対象外。
	 * @param {ScToolContext} ctx
	 * @returns {Promise<ScClaimAllResult>}
	 */
	async function claimAllTool(ctx) {
		var log = (ctx && ctx.log) || blog;
		var result = { presents: 0, missions: {} };
		// ---- プレゼント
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
		// ---- ミッション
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
	if (__scProbe.tools) __scProbe.tools.claimAll = claimAllTool;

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
		if (__scProbe.evalConditions([{ hasContext: 'produce-talk' }], snap)) {
			if (__scProbe.evalConditions([{ image: "fast_button_4_off.png" }])) await __scProbe.run([{ tapImage: "fast_button_4_off.png" }])
			if (__scProbe.evalConditions([{ hasContext: "produce-talk-promise2" }])) await produce.promiseAction(snap); // 約束の判断は Produce 側 (トラブル率 > 0 で断る)
			else if (__scProbe.evalConditions([{ hasContext: "produce-talk-interview" }])) await __scProbe.run([{ tapText: "取材を受けない" }]) // 取材は受けない
			else if (__scProbe.evalConditions([{ hasContext: "produce-talk-vovida3" }])) await __scProbe.run([{ tapImage: "icon_status_l_dance.png" }]) // TODO:可変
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
		// battle の開始/停止は遷移時だけ (毎 tick 呼ぶと start 側の
		// 「既に実行中です」ログが溜まるため)
		if (typeof __scBattle !== 'undefined') {
			var battleRunning = __scBattle.status().running;
			if (__scProbe.evalConditions([{ hasContext: "battle" }], snap)) {
				S.battleMiss = 0;
				if (!battleRunning) {
					// バトル側へ寄せる: 特化 (mode)、フェスなら gamemode=1、
					// プロデュースの流行が分かっていれば trend (審査員プラン用)
					if (__scBattle.battleUtil) __scBattle.battleUtil.mode = config.mode;
					if (__scBattle.config) {
						__scBattle.config.gamemode =
							__scProbe.evalConditions([{ hasContext: 'fesConcert' }], snap) ? 1 : 0;
						if (produce.state && produce.state.trend) {
							__scBattle.config.trend = produce.state.trend;
						}
						if (produce.state && produce.state.status) {
							var pst = produce.state.status;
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
		// プロデュース自動化 (W.I.N.G. フローチャート)
		if (config.produce) await produce.tick(snap);
	}

	function loop() {
		if (!S.running || S.busy) return;
		S.busy = true;
		// tick は async なので、完了まで busy を保って直列化する
		// (await せずに次 tick が走ると二重にタップしうる)
		(async () => {
			try {
				var p = probe();
				if (!p) { stop('__scProbe が見つからない'); return; }
				if ((now() - S.startedAt) / 60000 >= config.maxMinutes) {
					stop('時間上限 ' + config.maxMinutes + '分'); return;
				}
				var snap = null;
				try {
					// ツリー付きで取る (古いプローブでは snapshot() にフォールバック)
					snap = typeof p.snapshotWithTree === 'function'
						? p.snapshotWithTree() : p.snapshot();
				} catch (e) { /* 遷移中は次 tick で */ }
				if (!snap) return;
				S.ticks++;
				await tick(snap);
			} finally {
				S.busy = false;
				renderBadge();
			}
		})();
	}

	// ------------------------------------------------------------ プロデュース自動化
	// 攻略情報 (W.I.N.G.編) をフローチャートにして実行する。
	//
	//   ※ どの画面でも、ガイダンス (produce_guidance のマスク付き推奨表示:
	//      recommend_*.png + to_*_button.png) が出ていたら最優先でそのボタン
	//      を押す。他のボタンはマスクで押せない (回避不可能)。
	//      残り1週でファン数未達の時は、この強制イベントに乗る
	//      (例: recommend_audition → recommend_reflection)。
	//   [ホーム] ── restPending ──→ btnRest (休む)
	//      │
	//      ├─ SP が skillSp 以上 & 今週まだ振り返り未訪問 ─→ reflectionButton
	//      └─ produceButton ─→ [スケジュール]
	//                              ├─ トラブル率 > 8% ─→ 戻る (restPending を立ててホームで休む)
	//                              ├─ シーズン 2 以降 & 特化 (mode) が流行 1 位
	//                              │     & ノルマ未達 & メンタル > オーディション条件
	//                              │     (auditionMental) ─→ オーディションタブ
	//                              │     ─→ [オーディション]
	//                              │            出場前に SP が skillSp 以上 & 今週まだなら
	//                              │            このタブの振り返りボタン
	//                              │            (skillBoardControllButton) でスキル取得
	//                              │            未開放でなく条件を満たす最高レベルに決定で出場
	//                              │            (カルーセルは arrowNext で送る)
	//                              └─ 施設候補 (特化レッスン / ラジオ / トーク) の中から
	//                                   サポート配置数が最大の施設を優先し、同数なら
	//                                   必要度順 (特化 < modeTarget → 特化、
	//                                   メンタル < mentalTarget → ラジオ、
	//                                   全て満たせばトーク)
	//                                   ※ 雑誌には行かない (ファンはオーディションで稼ぐ)
	//                                   └─ 施設タップ → decisionButton で実行
	//   [スキルボード] 取得可能パネルを優先順でタップして選択 (序盤: 特化ライブ >
	//      上限UP / 中盤以降: 上限UP > 特化ライブ > 他ライブ > パッシブ) →
	//      acquireButton (習得する)。ライブスキルが4つ埋まっていると
	//      「忘れるスキルを選択」ダイアログが出るので、mode 以外の属性の
	//      スキルを選ぶ (無ければ属性なし、それも無ければ取得をキャンセル)。
	//      取得できるものが無ければ backButton で戻る。
	//   コミュ・選択肢・OK/次へ・バトルはセミオート側 (tick 前段) が処理する。
	//
	// state は「立ち寄った4画面の最新 snap」を保持して produceState に
	// マージさせることで更新する (画面ごとに読める項目が違うため)。
	// 例: トラブル率はスケジュールで、流行はホーム/オデで、SP はボードで読む。
	// プロデュース関連の実装クラス。生成したインスタンスを produce として
	// 公開する (__scAuto.produce / __scAuto.produceState)。
	/** W.I.N.G. プロデュース自動化の実装クラス (型は sc-auto.d.ts) */
	class Produce {
		static FAN_QUOTA = { 1: 1000, 2: 10000, 3: 50000, 4: 100000 };
		static FACILITY_BY_TEXTURE = {
			1: 'vocalLesson', 2: 'danceLesson', 3: 'visualLesson',
			4: 'radioWork', 5: 'talkWork', 6: 'magazineWork',
		};

		constructor() {
			// 立ち寄った4画面の最新 snap を保持し、produceState にマージして state 更新する
			this.snaps = { home: null, schedule: null, audition: null, skillboard: null };
			/** @type {ScProduceState | null} */
			this.state = null;          // 直近のマージ済み produceState
			this.lastActTick = -99;     // 最後にプロデュース操作をした tick (連続タップ防止)
			this.restPending = false;   // トラブル率 > 8 を見たのでホームで休む
			this.auditionWeekKey = null; // オーディション実施/見送り済みの週 (season:weeksLeft)
			this.auditionSwipes = 0;
			this.skillWeekKey = null;   // 振り返り訪問済みの週
			this.finalsReflected = false;   // 決勝期間で振り返り済みか (バトル開始でリセット)
			this.auditionSkillWeek = null;   // オデ前の振り返りを実施した週
			/** @type {ScSkillTree | null} */
			this.skillTree = null;      // スキルボードの依存グラフ (buildSkillTree が保存)
			this.boardZoomed = false;   // このボード訪問で縮小ボタンを押したか
			/** @type {{ season: number | null, status: ScProduceStatus | null } | null} */
			this.lastSeason = null;     // 前シーズンの番号 (シーズン替わり時に保持)
		}

		// ---- 状態読み取り (produceState) ----
		// W.I.N.G. プロデュース画面の状態読み取り。produceState(snap) または
		// produceState([snap, ...]) で複数画面をマージできる。引数なしなら
		// snapshot() を取る。画面ごとに読める項目だけを返し、無い項目は null / []。
		// 例外は投げない。
		// ユーザー確定ルール (2026-11-16):
		//  - 施設名は action_table_action_button_N_no_gauge.png の番号で同定:
		//    1=vocal, 2=dance, 3=visual, 4=radio, 5=talk, 6=雑誌
		//  - ヘッダー数値はファンノルマまでの残り: fans = quota[season] - headerNumber
		//    ノルマ: S1 1,000 / S2 10,000 / S3 50,000 / S4 100,000
		//  - 体力ゲージは読まない: トラブル率で判断し、8% を超えたら休む
		//    (stamina フィールドは意図的に無い)
		//  - 増加量表示 (+2000 等のダミー) は使わない。現在値のみ。
		/**
		 * @param {ScSnapshot | ScSnapshot[] | null} [snapOrSnaps]
		 * @returns {ScProduceState}
		 */
		produceState(snapOrSnaps) {
			if (snapOrSnaps === undefined) {
				var p = probe();
				snapOrSnaps = p ? p.snapshot() : null;
			}
			var snaps = Array.isArray(snapOrSnaps) ? snapOrSnaps : [snapOrSnaps];
			var out = {
				season: null, weeksLeft: null, idolRank: null,
				tension: null, // { grade: 's', level: 3 }
				memoryLevel: null, memoryNext: null,
				trend: null, // ['da','vo','vi'] (1位→3位)
				finals: null, // 'semifinal' | 'final' (決勝期間は produceButton のタグ画像から判定)
				promise: null, // { target, screen: 'home'|'schedule' } 約束の履行対象 (マーカーから判定)
				headerNumber: null, // 今シーズンのファンノルマまでの残り (ユーザー確定)
				fanQuota: null, // シーズンのファンノルマ
				fans: null, // fanQuota − headerNumber (ホーム画面でも導ける)
				fansToQuota: null, // ノルマまでの残り (fanQuota − 現在のファン数)
				// 体力ゲージは読まない (ユーザーの方針 2026-11-16)。
				// 代わりに troubleRate で判断し、8% を超えたら休む。stamina フィールド無し。
				status: null, // { vo, da, vi, me, sp, fan }
				troubleRate: null,
				facilities: [], // { slot, name, center, supports: [{id, bond|null}], promise }
				selectedFacility: null, // 選択中の施設名 (詳細パネルの action_table_base_N から判定)
				noticeBalloon: false, // icon_notice_balloon.png の有無 (意味は未確定)
				detailBond: null, // 選択中施設の詳細パネルの絆ゲージ (施設は selectedFacility で対応付け)
				auditions: [], // { banner, level, condition, recommended: null, locked, visible, center }
				skillBoard: null, // { sp, panels: [{ type, icon, iconId, cost, gold, locked, white, center, onScreen }] }
				screens: [],
				warnings: [],
			};
			if (!snaps || !snaps.length) { out.warnings.push('snapshot がありません'); return out; }

			snaps.forEach(function (snap) {
				if (!snap || typeof snap !== 'object') return;
				var texts = Array.isArray(snap.texts) ? snap.texts : [];
				var images = Array.isArray(snap.images) ? snap.images : [];
				var buttons = Array.isArray(snap.buttons) ? snap.buttons : [];

				// ---- 共通ヘルパー ----
				// ゲームの数値表記は 1,000 以上でカンマ付きになる (例: ファン数 "12,345")。
				// カンマを許容しないと Fan が読めず status が丸ごと null になる。
				function isDigitText(t) { return t && typeof t.text === 'string' && /^\d[\d,]*$/.test(t.text.trim()); }
				function parseDigitText(s) { return parseInt(String(s).trim().replace(/,/g, ''), 10); }
				function findText(re) {
					for (var i = 0; i < texts.length; i++) {
						var m = typeof texts[i].text === 'string' && texts[i].text.match(re);
						if (m) return { entry: texts[i], match: m };
					}
					return null;
				}
				function findImage(re) {
					for (var i = 0; i < images.length; i++) {
						if (typeof images[i].file === 'string' && re.test(images[i].file)) return images[i];
					}
					return null;
				}
				function nearestDigitText(x, y, dxMin, dxMax, dyMax) {
					var best = null; var bestD = Infinity;
					texts.forEach(function (t) {
						if (!isDigitText(t) || !t.center) return;
						var dx = t.center.x - x; var dy = t.center.y - y;
						if (dx < dxMin || dx > dxMax || Math.abs(dy) > dyMax) return;
						var d = Math.abs(dx) + Math.abs(dy);
						if (d < bestD) { bestD = d; best = t; }
					});
					return best ? parseDigitText(best.text) : null;
				}

				// ---- プロデュースホーム ----
				// シーズン/週/ヘッダーは全プロデュース画面共通のヘッダー領域に出る。
				// 画面種別の判定はホーム固有の要素 (流行画像 / produceButton) で行う。
				if (findImage(/^produce_top_trend_[a-z_]+\.png$/) ||
					buttons.some(function (b) { return b.name === 'produceButton'; })) {
					markScreen('home');
				}
				var season = findText(/^シーズン\s*(\d+)/);
				if (season) { out.season = parseInt(season.match[1], 10); }
				// 決勝期間は produceButton 自体が準決勝/決勝の入口になり、タグ画像が付く
				// (produce_top_btn_tag_final.png / _text_final.png、準決勝も同じ位置)。
				// 判定はラベル (text) を優先する: タグは装飾で、準決勝でも final の
				// 可能性があるため (準決勝の実サンプルは未取得)。
				var finalsImg = findImage(/^produce_top_btn_text_(semi_?final|final)\.png$/) ||
					findImage(/^produce_top_btn_tag_(semi_?final|final)\.png$/);
				if (finalsImg) out.finals = /semi/.test(finalsImg.file) ? 'semifinal' : 'final';
				// 約束マーカー (ホーム): icon_promise_l.png は履行週にだけ出て、履行対象の
				// ボタンに重なる (休み→btnRest、レッスン→produceButton)。子インデックスは
				// 一定しないので画像で探し、重なり面積が最大のボタンを対象とする。
				var promiseImg = findImage(/^icon_promise_l\.png$/);
				if (promiseImg && promiseImg.bounds &&
					(!out.promise || out.promise.screen !== 'schedule')) {
					var pBest = null; var pArea = 0;
					buttons.forEach(function (b) {
						if (!b || !b.bounds) return;
						if (b.name !== 'produceButton' && b.name !== 'btnRest' &&
							b.name !== 'reflectionButton') return;
						var ox = Math.min(promiseImg.bounds.x + promiseImg.bounds.width,
							b.bounds.x + b.bounds.width) - Math.max(promiseImg.bounds.x, b.bounds.x);
						var oy = Math.min(promiseImg.bounds.y + promiseImg.bounds.height,
							b.bounds.y + b.bounds.height) - Math.max(promiseImg.bounds.y, b.bounds.y);
						if (ox > 0 && oy > 0 && ox * oy > pArea) { pArea = ox * oy; pBest = b.name; }
					});
					if (pBest) out.promise = { target: pBest, screen: 'home' };
				}
				var weekImg = findImage(/^text_week_(\d+)\.png$/);
				if (weekImg) { out.weeksLeft = parseInt(weekImg.file.match(/^text_week_(\d+)\.png$/)[1], 10); }
				var rankImg = findImage(/^icon_idol_rank_([a-z])\.png$/);
				if (rankImg) out.idolRank = rankImg.file.match(/^icon_idol_rank_([a-z])\.png$/)[1];
				var tensionImg = findImage(/^icon_tension_([a-z])_(\d+)\.png$/);
				if (tensionImg) {
					var tm = tensionImg.file.match(/^icon_tension_([a-z])_(\d+)\.png$/);
					out.tension = { grade: tm[1], level: parseInt(tm[2], 10) };
				}
				var memImg = findImage(/^text_memory_appeal_level_(\d+)\.png$/);
				if (memImg) out.memoryLevel = parseInt(memImg.file.match(/^text_memory_appeal_level_(\d+)\.png$/)[1], 10);
				var ato = findText(/^あと$/);
				if (ato && ato.entry.center) {
					var nx = nearestDigitText(ato.entry.center.x, ato.entry.center.y, 0, 60, 10);
					if (nx !== null) out.memoryNext = nx;
				}
				var trendImg = findImage(/^produce_top_trend_([a-z_]+)\.png$/);
				if (trendImg) {
					out.trend = trendImg.file.match(/^produce_top_trend_([a-z_]+)\.png$/)[1].split('_');
				}
				var headerNum = null;
				texts.forEach(function (t) {
					// ヘッダー数値は bounds 高さ 34。スキル画面のコスト文字 (高さ ~20) が
					// 同じ領域に入ることがあるので高さで区別する。
					if (isDigitText(t) && t.center && t.center.y < 70 && t.center.x > 700 && t.center.x < 850 &&
						t.bounds && t.bounds.height >= 30) {
						headerNum = parseDigitText(t.text);
					}
				});
				if (headerNum !== null) out.headerNumber = headerNum;
				// 体力ゲージは読まない (ユーザーの方針 2026-11-16)。
				// 代わりにトラブル率で判断し、8% を超えたら休む。
				// stamina フィールドは意図的に無し。troubleRate がその代理。

				// ---- ステータスパネル (行動選択画面) ----
				// icon_status_vocal/dance/visual/mental/sp/fan.png の右隣の数値が現在値。
				// 増加量 (+21 等) は別行・別アイコン配置なので混ざらない。
				var statusKeys = [
					['vocal', 'vo'], ['dance', 'da'], ['visual', 'vi'],
					['mental', 'me'], ['sp', 'sp'], ['fan', 'fan'],
				];
				var status = {}; var statusFound = 0;
				statusKeys.forEach(function (kv) {
					// 同名アイコンが複数ある画面がある (オーディション一覧では各エントリーの
					// 推奨パラメータ欄にも icon_status_* が並ぶ)。右隣に数値テキストを持つ
					// ものを1つ選ぶ。カルーセルの推奨欄は '---' しか無いので拾われない。
					var icons = images.filter(function (im) {
						return typeof im.file === 'string' &&
							new RegExp('^icon_status_' + kv[0] + '\\.png$').test(im.file);
					});
					for (var j = 0; j < icons.length; j++) {
						var icon = icons[j];
						if (!icon.center) continue;
						// fan の値はアイコンから約 141px 右 (他は約 76px)。dxMax は 160 まで許す。
						// 増加量テキストは別行 (dy 約 -45) なので dyMax 15 で混ざらない。
						var v = nearestDigitText(icon.center.x, icon.center.y, 0, 160, 15);
						if (v !== null) { status[kv[1]] = v; statusFound++; break; }
					}
				});
				if (statusFound === 6) { out.status = status; markScreen('schedule'); }
				var troubleBase = findImage(/^trouble_rate_base\.png$/);
				if (troubleBase && troubleBase.center) {
					var tr = nearestDigitText(troubleBase.center.x, troubleBase.center.y, -60, 60, 40);
					if (tr !== null) out.troubleRate = tr;
				}

				// ---- 施設 (行動選択・レッスン/お仕事タブ) ----
				// スロットボタン 6 個は y 約 460〜490 の横並び。path の /3/N がスロット番号。
				var slotBtns = buttons.filter(function (b) {
					return b && b.center && b.center.y >= 400 && b.center.y <= 550 &&
						b.center.x >= 250 && b.center.x <= 1100 &&
						(typeof b.name === 'string' || (typeof b.path === 'string' && /\/3\/\d+$/.test(b.path)));
				}).sort(function (a, b) { return a.center.x - b.center.x; });
				if (slotBtns.length === 6) {
					markScreen('schedule');
					out.facilities = slotBtns.map(function (b, i) {
						var slot = i;
						var pm = typeof b.path === 'string' && b.path.match(/\/3\/(\d+)$/);
						if (pm) slot = parseInt(pm[1], 10);
						// 施設名はテクスチャ番号で同定 (ユーザー確定ルール)。
						// action_table_action_button_N_no_gauge.png がスロット中心と同 x にある。
						var name = (typeof b.name === 'string' ? b.name : null);
						var texNum = null;
						images.forEach(function (im) {
							var tm = typeof im.file === 'string' &&
								im.file.match(/^action_table_action_button_(\d+)_no_gauge\.png$/);
							if (tm && im.center && Math.abs(im.center.x - b.center.x) < 30 &&
								Math.abs(im.center.y - b.center.y) < 60) {
								texNum = parseInt(tm[1], 10);
							}
						});
						if (texNum !== null && Produce.FACILITY_BY_TEXTURE[texNum]) name = Produce.FACILITY_BY_TEXTURE[texNum];
						var supports = [];
						images.forEach(function (im) {
							var m = typeof im.file === 'string' && im.file.match(/^images\/content\/characters\/icon_circle\/(\d+)\.png$/);
							if (!m || !im.center) return;
							if (Math.abs(im.center.x - b.center.x) > 73 || im.center.y < b.center.y) return;
							var bond = null;
							images.forEach(function (g) {
								var gm = typeof g.file === 'string' && g.file.match(/^friendship_gage_(\d+)_s\.png$/);
								if (gm && g.center && Math.abs(g.center.x - im.center.x) < 30 && Math.abs(g.center.y - im.center.y) < 30) {
									bond = parseInt(gm[1], 10);
								}
							});
							supports.push({ id: parseInt(m[1], 10), bond: bond });
						});
						supports.sort(function (a, b2) { return a.id - b2.id; });
						// 約束マーカー (スケジュール): promise_icon_s.png が履行対象の施設
						// ボタンのサブツリー内・左上に出る (タブ左端の同画像は対象外)。
						var promised = images.some(function (im) {
							if (im.file !== 'promise_icon_s.png') return false;
							if (typeof im.path === 'string' && typeof b.path === 'string' &&
								im.path.indexOf(b.path + '/') === 0) return true;
							if (!im.center) return false;
							var pdx = im.center.x - b.center.x; var pdy = im.center.y - b.center.y;
							return pdx >= -110 && pdx <= 0 && pdy >= -90 && pdy <= 0;
						});
						return { slot: slot, name: name, texture: texNum, center: b.center, supports: supports, promise: promised };
					});
					var promisedFac = out.facilities.filter(function (f) { return f.promise; })[0];
					if (promisedFac) out.promise = { target: promisedFac.name, screen: 'schedule' };
					out.noticeBalloon = !!findImage(/^icon_notice_balloon\.png$/);
					var detailGage = findImage(/^friendship_gage_(\d+)\.png$/);
					if (detailGage) out.detailBond = parseInt(detailGage.file.match(/^friendship_gage_(\d+)\.png$/)[1], 10);
					// 選択中の施設は詳細パネルの土台テクスチャ番号で同定する
					// (実サンプルで確認: Vi 選択中は action_table_base_3.png、
					// 未タップの初期表示は base_1)。
					var detailBase = findImage(/^action_table_base_(\d+)\.png$/);
					if (detailBase) {
						var selNum = parseInt(detailBase.file.match(/^action_table_base_(\d+)\.png$/)[1], 10);
						if (Produce.FACILITY_BY_TEXTURE[selNum]) out.selectedFacility = Produce.FACILITY_BY_TEXTURE[selNum];
					}
				}

				// ---- オーディション一覧 ----
				// バナー 4 枚はカルーセルで画面外にも並ぶ (x>1136)。1 枚のスナップから全件読める。
				var banners = images.filter(function (im) {
					return typeof im.file === 'string' &&
						/^images\/content\/produce_auditions\/banner\/(\d+)\.jpg$/.test(im.file);
				}).sort(function (a, b) { return a.center.x - b.center.x; });
				if (banners.length) {
					markScreen('audition');
					out.auditions = banners.map(function (bn) {
						var num = parseInt(bn.file.match(/banner\/(\d+)\.jpg$/)[1], 10);
						var bx = bn.center.x; var by = bn.center.y;
						var level = null; var condition = null; var recCount = 0;
						texts.forEach(function (t) {
							if (!t.center) return;
							var dx = t.center.x - bx; var dy = t.center.y - by;
							if (isDigitText(t) && dx >= 150 && dx <= 400 && dy >= -30 && dy <= 60) {
								level = parseDigitText(t.text);
							}
							if (typeof t.text === 'string' && t.text.indexOf('アイドルランク') !== -1 &&
								dx >= 200 && dx <= 400 && dy >= -60 && dy <= 30) {
								condition = t.text;
							}
							if (t.text === '---' && dx >= 0 && dx <= 400 && dy >= 80 && dy <= 160) recCount++;
						});
						// 未開放のエントリには audition_content_base_mask.png と
						// rule_dialog (出場条件の説明) が付く (実機確認: banner 004)
						var parent = bn.path ? bn.path.slice(0, bn.path.lastIndexOf('/')) : '';
						var locked = images.some(function (im) {
							return im.file === 'audition_content_base_mask.png' && parent &&
								im.path && im.path.indexOf(parent + '/') === 0;
						});
						return {
							banner: num, level: level, condition: condition,
							recommended: null, // 推奨パラメータは '---' で読めない (recCount: 4 件確認)
							locked: locked, // 未開放 (マスク + ルールダイアログ付き)
							visible: bx >= 0 && bx <= 1136 && by >= 0 && by <= 640,
							center: bn.center,
						};
					});
					// 流行は trend_icon の x 順 (ホームのファイル名順と一致)
					var trendIcons = images.filter(function (im) {
						return typeof im.file === 'string' && /^trend_icon_(dance|vocal|visual)\.png$/.test(im.file);
					}).sort(function (a, b) { return a.center.x - b.center.x; });
					if (trendIcons.length === 3) {
						var map = { dance: 'da', vocal: 'vo', visual: 'vi' };
						out.trend = trendIcons.map(function (im) {
							return map[im.file.match(/^trend_icon_(dance|vocal|visual)\.png$/)[1]];
						});
					}
				}

				// ---- スキルボード (振り返り) ----
				var bases = images.filter(function (im) {
					return im.file === 'skill_panel_base.png' || im.file === 'skill_panel_base_gold.png';
				});
				if (bases.length) {
					markScreen('skill');
					var spIcon = findImage(/^icon_status_sp\.png$/);
					var sp = null;
					if (spIcon && spIcon.center) sp = nearestDigitText(spIcon.center.x, spIcon.center.y, 0, 150, 12);
					var panels = bases.map(function (base) {
						var c = base.center;
						var icon = null;
						images.forEach(function (im) {
							if (typeof im.file === 'string' && /skills\/icon\//.test(im.file) && im.center &&
								Math.abs(im.center.x - c.x) < 30 && Math.abs(im.center.y - c.y) < 30) icon = im;
						});
						var type = null; var iconId = null;
						if (icon) {
							var im2 = icon.file.match(/^(active|passive|limit_break)_skills\/icon\/(\d+)\.png$/);
							if (im2) {
								type = im2[1] === 'active' ? 'live' : im2[1] === 'passive' ? 'passive' : 'limit';
								iconId = parseInt(im2[2], 10);
							}
						}
						var cost = null; var bestCostD = Infinity;
						texts.forEach(function (t) {
							if (isDigitText(t) && t.center) {
								// コストはパネル中心の右下 (+13px, +30px 付近)。最も近いものを1つだけ取る。
								// 隣の SP 表示 '0' (左側) を拾わないよう dx >= 0 に限定する。
								var cdx = t.center.x - c.x; var cdy = t.center.y - c.y;
								if (cdx >= 0 && cdx <= 30 && cdy >= 10 && cdy <= 60) {
									var d = cdx + cdy;
									if (d < bestCostD) { bestCostD = d; cost = parseDigitText(t.text); }
								}
							}
						});
						function nearFile(re) {
							return images.some(function (im) {
								return typeof im.file === 'string' && re.test(im.file) && im.center &&
									Math.abs(im.center.x - c.x) < 5 && Math.abs(im.center.y - c.y) < 5;
							});
						}
						var isGray = nearFile(/^layer_skill_panel_gray\.png$/);
						var isWhite = nearFile(/^layer_skill_panel_white\.png$/);
						// パネルの同定: ベース画像のツリー path 末尾2要素が (チェーン番号, 連番)。
						// 依存グラフ (buildSkillTree) のノード ID に使う。
						var pm = typeof base.path === 'string' && base.path.match(/\/(\d+)\/(\d+)$/);
						var group = pm ? parseInt(pm[1], 10) : null;
						var index = pm ? parseInt(pm[2], 10) : null;
						return {
							type: type, icon: icon ? icon.file : null, iconId: iconId, cost: cost,
							gold: base.file === 'skill_panel_base_gold.png',
							locked: nearFile(/^skill_panel_lock(_gold)?\.png$/),
							white: isWhite,
							gray: isGray,
							// 状態: white = 前提を満たして開放可能 / gray = 前提未達で開放不可 /
							// どちらでもない = 取得済み (実スナップで確認したゲーム側の表示規則)
							state: isGray ? 'blocked' : isWhite ? 'ready' : 'acquired',
							group: group, index: index,
							id: pm ? 'g' + group + ':' + index
								: 'xy:' + Math.round(c.x) + ',' + Math.round(c.y),
							center: c,
							onScreen: c.x >= 0 && c.x <= 1136 && c.y >= 0 && c.y <= 640,
						};
					});
					panels.sort(function (a, b) { return a.center.y - b.center.y || a.center.x - b.center.x; });
					out.skillBoard = { sp: sp, panels: panels };
				}

				function markScreen(name) {
					if (out.screens.indexOf(name) === -1) out.screens.push(name);
				}
			});

			// ---- ヘッダー数値 → ファン数 (ユーザー確定: ノルマまでの残り) ----
			if (out.season !== null && Produce.FAN_QUOTA[out.season] !== undefined) {
				out.fanQuota = Produce.FAN_QUOTA[out.season];
			}
			if (out.fanQuota !== null && out.headerNumber !== null) {
				out.fans = out.fanQuota - out.headerNumber;
			}
			// ノルマまでの残り。ヘッダーから導けない場合はパネルのファン数を使う
			var fansNow = out.fans !== null ? out.fans :
				(out.status && out.status.fan != null ? out.status.fan : null);
			if (out.fanQuota !== null && fansNow !== null) {
				out.fansToQuota = out.fanQuota - fansNow;
			}
			if (out.status && out.status.fan !== undefined && out.fans !== null &&
				out.status.fan !== out.fans) {
				out.warnings.push('ファン数の食い違い: パネル fan=' + out.status.fan +
					' / ヘッダーからの導出 fans=' + out.fans);
			}

			if (out.noticeBalloon) {
				out.warnings.push('icon_notice_balloon あり。約束マーカーの同定は後回しの方針 (sc-auto で約束自動キャンセル予定)');
			}
			return out;
		}

		/**
		 * @param {ScProduceState} single produceState の結果
		 * @returns {string | null}
		 */
		classifyScreen(single) {
			if (!single) return null;
			if (single.skillBoard) return 'skillboard';
			if (single.auditions && single.auditions.length) return 'audition';
			if (single.facilities && single.facilities.length) return 'schedule';
			if (single.screens && single.screens.indexOf('home') >= 0) return 'home';
			return null;
		}

		/**
		 * @param {ScProduceState} st
		 * @returns {string}
		 */
		weekKeyOf(st) {
			return (st.season == null ? '?' : st.season) + ':' +
				(st.weeksLeft == null ? '?' : st.weeksLeft);
		}

		// シーズン内の週番号 (1..8)。weeksLeft は残り週数なので 9 - weeksLeft。
		/**
		 * @param {ScProduceState} st
		 * @returns {number | null}
		 */
		weekInSeason(st) {
			if (!st || st.season == null || st.weeksLeft == null) return null;
			return 9 - st.weeksLeft;
		}

		// 通算週 (1..32)。不明なら null。
		/**
		 * @param {ScProduceState} st
		 * @returns {number | null}
		 */
		absWeek(st) {
			var w = this.weekInSeason(st);
			return w == null ? null : (st.season - 1) * 8 + w;
		}

		// 今週が auditionPlan の週か (trueEnd 有効時のみ)
		/**
		 * @param {ScProduceState} st
		 * @returns {boolean}
		 */
		isPlanWeek(st) {
			if (!config.trueEnd || !Array.isArray(config.auditionPlan)) return false;
			var w = this.weekInSeason(st || {});
			if (!st || st.season == null || w == null) return false;
			return config.auditionPlan.some(function (p) { return p.season === st.season && p.week === w; });
		}

		/**
		 * @param {ScSnapshot} snap
		 * @param {string} substr
		 * @returns {ScSnapButton | null}
		 */
		findButtonByTex(snap, substr) {
			var found = null;
			(snap.buttons || []).forEach(function (b) {
				if (found) return;
				if (((b.texture || '').indexOf(substr) >= 0) ||
					((b.id || '').indexOf(substr) >= 0)) found = b;
			});
			return found;
		}

		/**
		 * @param {string[] | null} trend
		 * @param {number} mode
		 * @returns {number | null}
		 */
		trendRankOf(trend, mode) {
			if (!trend) return null;
			var code = { 1: 'vo', 2: 'da', 3: 'vi' }[mode];
			var i = trend.indexOf(code);
			return i < 0 ? null : i + 1;
		}

		// フローチャートの施設決定。候補は必要度順 (メンタル不足 → ラジオ、
		// SP 不足 → トーク、特化レッスンは常時候補) に並べ、候補の中では
		// サポートが配置されている施設を優先する (攻略情報の方針)。
		// サポートがどこにもいなければ必要度が最優先の候補を選ぶ。
		// 雑誌には行かない (ファンはオーディションで稼ぐ方針)
		/**
		 * 前シーズンのノルマ (目標) に対して今の値が未達の項目の施設名。
		 * 判定は今の status を前シーズンの目標と比べる (mode → mental の順。
		 * SP はこの処理の対象外)。今シーズンのノルマ未達より優先される。
		 * 無ければ null。
		 * @param {ScProduceState} st
		 * @returns {string | null}
		 */
		lastSeasonUnmetName(st) {
			var prev = this.lastSeason;
			if (prev == null || !st || !st.status) return null;
			var modeVal = st.status[{ 1: 'vo', 2: 'da', 3: 'vi' }[config.mode]];
			var modeT = config.modeTarget[prev];
			if (modeVal != null && modeT != null && modeVal < modeT) {
				return { 1: 'vocalLesson', 2: 'danceLesson', 3: 'visualLesson' }[config.mode];
			}
			var mentT = config.mentalTarget[prev];
			if (st.status.me != null && mentT != null && st.status.me < mentT) return 'radioWork';
			return null;
		}

		/**
		 * @param {ScProduceState} st
		 * @returns {string | null}
		 */
		decideFacilityName(st) {
			var byName = {};
			(st.facilities || []).forEach(function (f) { byName[f.name] = f; });
			// 約束の履行週は対象施設を最優先する。検出だけして選考に使わないと、
			// メンタル不足で radioWork が勝って約束が破れてしまう (実 fixture で再現)。
			// ホーム側の target (produceButton / btnRest) は施設名でないため対象外。
			if (st.promise && byName[st.promise.target]) return st.promise.target;
			// 前シーズンのノルマに対して今の値が未達の項目は、約束の次に
			// 優先する (今シーズンのノルマ未達やサポート配置数より優先)。
			var carry = this.lastSeasonUnmetName(st);
			if (carry && byName[carry]) return carry;
			var spec = { 1: 'vocalLesson', 2: 'danceLesson', 3: 'visualLesson' }[config.mode];
			var names = [spec, 'radioWork', 'talkWork'].filter(function (n) { return byName[n]; });
			if (!names.length) return spec;
			// 必要度順 (サポート配置数が同数のときの優先順位):
			//   特化が modeTarget 未満なら特化、次にメンタルが mentalTarget
			//   未満ならラジオ、全て満たせば SP (トーク)。
			//   status が読めないときは特化を先頭にする。
			var order;
			if (!st.status) {
				order = [spec, 'radioWork', 'talkWork'];
			} else {
				var modeVal = st.status[{ 1: 'vo', 2: 'da', 3: 'vi' }[config.mode]];
				var modeT = config.modeTarget[st.season];
				var mentT = config.mentalTarget[st.season];
				if (modeVal != null && modeT != null && modeVal < modeT) {
					order = [spec, 'radioWork', 'talkWork'];
				} else if (st.status.me != null && mentT != null && st.status.me < mentT) {
					order = ['radioWork', spec, 'talkWork'];
				} else {
					order = ['talkWork', spec, 'radioWork'];
				}
			}
			var rank = {};
			order.forEach(function (n, i) { rank[n] = i; });
			// サポート配置数が最大の施設を優先し、同数なら必要度順で決める
			names.sort(function (a, b) {
				var d = (byName[b].supports || []).length - (byName[a].supports || []).length;
				if (d !== 0) return d;
				return rank[a] - rank[b];
			});
			return names[0];
		}

		// 約束の提案コミュ (produce-talk-promise2) の判断は Produce 側で行う。
		// トラブル率 > 0% なら約束を断り、0% (または不明) なら受ける。
		// 率は Produce の保持状態 (直近に訪れたスケジュール画面) から読む。
		// 約束を断る: 「いいよ」を含まない方の選択肢をタップする。断れたら true。
		/**
		 * @param {ScSnapshot} snap
		 * @returns {Promise<boolean>}
		 */
		async declinePromise(snap) {
			var choices = talkDb.choices(snap);
			var no = null;
			for (var i = 0; i < choices.length; i++) {
				if (choices[i].text.indexOf('いいよ') === -1) { no = choices[i]; break; }
			}
			if (!no) return false;
			await __scProbe.tap(no.center);
			return true;
		}

		// 提案コミュのテキストから「○週間後」を読む。ゲーム内表記は漢数字で、
		// 変換対象は 1〜5 のみ。読めなければ null。
		// 「来週」は 1 週間後として扱う。
		/**
		 * @param {ScSnapshot} snap
		 * @returns {number | null}
		 */
		promiseWeeksAhead(snap) {
			var KANJI = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5 };
			var texts = (snap && snap.texts) || [];
			for (var i = 0; i < texts.length; i++) {
				var t = String((texts[i] && texts[i].text) || '');
				var m = t.match(/([一二三四五])\s*週間後/);
				if (m) return KANJI[m[1]];
				if (t.indexOf('来週') !== -1) return 1;
			}
			return null;
		}

		/**
		 * @param {ScSnapshot} snap
		 * @returns {Promise<boolean>}
		 */
		async promiseAction(snap) {
			// True End 計画: 履行週が auditionPlan の週と被る約束は断る
			if (config.trueEnd && Array.isArray(config.auditionPlan) && config.auditionPlan.length) {
				var ahead = this.promiseWeeksAhead(snap);
				if (ahead != null) {
					var cur = this.absWeek(this.produceState(snap));
					if (cur == null) cur = this.absWeek(this.state || {});
					if (cur != null) {
						var due = cur + ahead;
						var hit = config.auditionPlan.some(function (p) {
							return (p.season - 1) * 8 + p.week === due;
						});
						if (hit && await this.declinePromise(snap)) {
							blog('プロデュース: 約束を断る (履行週がオーディション計画と競合)');
							return true;
						}
					}
				}
			}
			var trouble = this.state && this.state.troubleRate != null ? this.state.troubleRate : null;
			if (trouble == null) {
				var st = this.produceState(snap);
				if (st && st.troubleRate != null) trouble = st.troubleRate;
			}
			if (trouble != null && trouble > 0) {
				if (await this.declinePromise(snap)) {
					blog('プロデュース: 約束を断る (トラブル率 ' + trouble + '%)');
					return true;
				}
				blog('プロデュース: 約束を断りたいが選択肢が特定できない (トラブル率 ' + trouble + '%)');
				return false;
			}
			await __scProbe.run([{ tapText: 'いいよ' }]);
			return true;
		}

		/**
		 * @param {ScProduceState} st
		 * @returns {number | null}
		 */
		knownSp(st) {
			// ステータスパネル (毎週スケジュールで更新される) を優先する。
			// ボードの SP は最後にボードを訪れた時点の値で固定されるため、
			// そちらを優先すると SP を使い切った週以降 knownSp が閾値を
			// 超えなくなり、二度と振り返りに行けなくなる。
			if (st.status && st.status.sp != null) return st.status.sp;
			if (st.skillBoard && st.skillBoard.sp != null) return st.skillBoard.sp;
			return null;
		}

		/**
		 * @param {ScSnapshot} snap
		 * @returns {Promise<void>}
		 */
		async tick(snap) {
			// バトル中は決勝期間の振り返り済みフラグのリセットだけ行う。
			// バトル中は produce 文脈 (パス判定) が外れるため、この処理は
			// produce ゲートより前に置かないとリセットが走らず、準決勝で
			// 振り返った分が残って決勝前に再度振り返れなくなる。
			// リセットをバトル開始に置くのは、準決勝→決勝は必ずバトルを
			// 挟むため。ステージ名をキーにすると、準決勝のタグ画像が
			// 決勝と同じ (tag_final) だった場合に決勝分が消費されてしまう。
			if (__scProbe.evalConditions([{ hasContext: 'battle' }], snap)) {
				if (this.finalsReflected) blog('プロデュース: バトル開始で振り返り済みをリセット');
				this.finalsReflected = false;
				return;
			}
			// プロデュースでない
			if (!__scProbe.evalConditions([{ hasContext: 'produce' }], snap)) return;

			// コミュ中はセミオート側に任せる
			if (__scProbe.evalConditions([{ hasContext: 'produce-talk' }], snap)) return;
			// 立ち寄った画面の snap を保持し、マージして state を更新する
			var cur = this.classifyScreen(this.produceState(snap));
			if (cur) this.snaps[cur] = snap;
			// ボードを離れたら縮小済みフラグを戻す (縮小状態は画面遷移でリセットされる)
			if (cur !== 'skillboard') this.boardZoomed = false;
			// マージ順: status はスケジュール画面のパラメータ欄が正。
			// オーディション画面にも同じ欄があり、古い audition snap の
			// status で新しい schedule snap を上書きすると、メンタルが
			// 目標を超えても古い値でラジオを選び続ける。schedule を後に置く。
			var st = this.produceState([this.snaps.home, this.snaps.audition, this.snaps.schedule, this.snaps.skillboard].filter(Boolean));
			// シーズンが替わったら、前シーズンの番号を保持する
			// (前シーズンのノルマと今の値の比較に使う。decideFacilityName)。
			// 週替わりでは保持しない。
			if (this.state && this.state.season != null && st.season != null &&
				this.state.season !== st.season) {
				this.lastSeason = this.state.season;
			}
			this.state = st;
			// スキルボードにいる間に依存グラフを更新する (経路計画用)
			if (cur === 'skillboard' && st.skillBoard) this.buildSkillTree(st.skillBoard);
			// ガイダンス (マスク付きの推奨表示) が出ていたら、そのボタンに従う。
			// 残り1週でファン数未達の時などに発生し、他はマスクで押せない (回避不可能)。
			var guide = (snap.buttons || []).filter(function (b) {
				return typeof b.texture === 'string' && /^to_[a-z_]+_button\.png/.test(b.texture);
			})[0];
			if (guide) {
				if (S.ticks - this.lastActTick < 3) return;
				await __scProbe.tap(guide.center);
				this.lastActTick = S.ticks;
				blog('プロデュース: ガイダンスに従う (' + guide.texture.split('@')[0] + ')');
				return;
			}
			if (!cur) return;
			if (S.ticks - this.lastActTick < 3) return; // 遷移待ち (連続タップ防止)
			var acted = false;
			if (cur === 'home') acted = await this.homeAction(st);
			else if (cur === 'schedule') acted = await this.scheduleAction(st, snap);
			else if (cur === 'audition') acted = await this.auditionAction(st, snap);
			else if (cur === 'skillboard') acted = await this.skillboardAction(st, snap);
			if (acted) this.lastActTick = S.ticks;
		}

		/**
		 * @param {ScProduceState} st
		 * @returns {Promise<boolean>} 操作したら true
		 */
		async homeAction(st) {
			// 決勝/準決勝期間: 入る前に振り返りでスキル取得する (ユーザーの方針)。
			// 休みの分岐は使わない。振り返り済みは finalsReflected で管理し、
			// バトル開始でリセットする (準決勝と決勝で別々に1回ずつ)。
			if (st.finals) {
				var stageName = st.finals === 'final' ? '決勝' : '準決勝';
				var fsp = this.knownSp(st);
				var canReflect = config.skill && fsp != null && fsp >= config.skillSp &&
					!this.finalsReflected;
				if (canReflect) {
					// フラグはタップ成功後に立てる。ボタンが見つからず
					// reject された場合に先に立ててしまうと、振り返れない
					// まま入場してしまう (失敗はログに残して次 tick で再試行)
					try {
						await __scProbe.tap('reflectionButton');
					} catch (e) {
						blog('プロデュース: ' + stageName + '前の振り返りに失敗 (' +
							(e && e.message ? e.message : e) + ')');
						return true;
					}
					this.finalsReflected = true;
					blog('プロデュース: ' + stageName + '前に振り返りへ (SP ' + fsp + ')');
					return true;
				}
				// 見送りの理由がログで分かるように条件を残す
				blog('プロデュース: ' + stageName + '前の振り返り見送り (SP ' + fsp +
					' / 必要 ' + config.skillSp + ' / 振り返り済み ' + this.finalsReflected +
					' / skill ' + config.skill + ')');
				await __scProbe.tap('produceButton');
				blog('プロデュース: ' + stageName + 'へ');
				return true;
			}
			// 休み約束: 履行対象が btnRest の週は休んで約束を履行する。
			// 通常分岐では休みは restPending (トラブル率) でしか選ばれず、
			// 約束があっても履行されなかった。
			if (st.promise && st.promise.target === 'btnRest') {
				await __scProbe.tap('btnRest');
				this.restPending = false;
				blog('プロデュース: 約束を履行 (休む)');
				return true;
			}
			// レッスン/お仕事約束がある週は休まない (約束を優先)。
			// restPending は消化せずに落とす (率は次のスケジュールで再読する)。
			if (this.restPending && st.promise && st.promise.target !== 'btnRest') {
				this.restPending = false;
				blog('プロデュース: 約束を優先し、休まない');
			}
			if (this.restPending) {
				await __scProbe.tap('btnRest');
				this.restPending = false;
				blog('プロデュース: 休む (トラブル率が高かった)');
				return true;
			}
			var sp = this.knownSp(st);
			if (config.skill && sp != null && sp >= config.skillSp &&
				this.skillWeekKey !== this.weekKeyOf(st)) {
				this.skillWeekKey = this.weekKeyOf(st);
				await __scProbe.tap('reflectionButton');
				blog('プロデュース: 振り返りへ (SP ' + sp + ')');
				return true;
			}
			await __scProbe.tap('produceButton');
			return true;
		}

		/**
		 * @param {ScProduceState} st
		 * @param {ScSnapshot} snap
		 * @returns {Promise<boolean>} 操作したら true
		 */
		async scheduleAction(st, snap) {
			// トラブル率 > 8% なら休む (率はこの画面でだけ読める)。
			// ただし約束がある週は約束を優先し、休まない (履行が先)。
			if (st.troubleRate != null && st.troubleRate > 8 && !st.promise) {
				this.restPending = true;
				var back = this.findButtonByTex(snap, 'back_button.png');
				if (back) {
					await __scProbe.tap(back.center);
					blog('プロデュース: トラブル率 ' + st.troubleRate + '% → 戻って休む');
					return true;
				}
				return false;
			}
			// 特化が流行 1 位の週だけオーディションへ (ノルマ未達のときだけ)
			// ただしメンタルがオーディション条件以下なら行かない。
			// 約束の履行週はオーディション分岐をしない (約束の施設を履行する)。
			// シーズン 1 は攻略情報に合わせてオーディションに行かない
			// (ラジオ / トーク中心に基礎を固める)。
			var rank = this.trendRankOf(st.trend, config.mode);
			var mentalTarget = config.auditionMental[st.season];
			var mentalOk = !(st.status && st.status.me != null && mentalTarget != null) ||
				st.status.me > mentalTarget;
			var quotaUnmet = st.fansToQuota == null || st.fansToQuota > 0;
			// True End 計画週は条件なし (シーズン/流行/メンタル/ノルマ不問) で行く。
			// 約束週に行かないのは従来どおり (競合する約束は提案時点で断る)。
			var planWeek = this.isPlanWeek(st);
			if (config.audition && !st.promise && this.auditionWeekKey !== this.weekKeyOf(st) &&
				(planWeek || (st.season !== 1 && rank === 1 && mentalOk && quotaUnmet))) {
				var tab = this.findButtonByTex(snap, 'on_audition.png');
				if (tab) {
					await __scProbe.tap(tab.center);
					blog(planWeek ? 'プロデュース: オーディションへ (True End 計画週)' :
						'プロデュース: オーディションへ (特化が流行 ' + rank + ' 位)');
					return true;
				}
			}
			// 施設を実行する。決定ボタンを押す前に、snap の選択中の施設が
			// 意図した施設と一致するか確認する。ズレていたら施設タップから
			// やり直す (最大 3 回)。確認できないまま決定は押さない。
			var name = this.decideFacilityName(st);
			var fac = null;
			(st.facilities || []).forEach(function (f) { if (!fac && f.name === name) fac = f; });
			if (!fac) return false;
			var decided = false;
			for (var attempt = 0; attempt < 3 && !decided; attempt++) {
				await __scProbe.tap(fac.center);
				await sleepMs(400);
				var stNow = this.produceState(__scProbe.snapshot());
				if (stNow.selectedFacility === name) decided = true;
				else blog('プロデュース: 選択中の施設が不一致 (意図: ' + name + ' / 実際: ' +
					(stNow.selectedFacility || '不明') + ') → 施設タップからやり直し');
			}
			if (!decided) {
				blog('プロデュース: 選択中の施設を確認できず、決定ボタンは押さない');
				return false;
			}
			await __scProbe.tap('decisionButton');
			blog('プロデュース: ' + name + ' を実行');
			return true;
		}

		/**
		 * @param {ScProduceState} st
		 * @param {ScSnapshot} snap
		 * @returns {Promise<boolean>} 操作したら true
		 */
		async auditionAction(st, snap) {
			if (this.auditionWeekKey === this.weekKeyOf(st)) return false; // 今週は出場/見送り済み
			// 出場前に、このタブにある振り返りボタンでスキル取得する
			var sp = this.knownSp(st);
			if (config.skill && sp != null && sp >= config.skillSp &&
				this.auditionSkillWeek !== this.weekKeyOf(st)) {
				this.auditionSkillWeek = this.weekKeyOf(st);
				await __scProbe.tap('skillBoardControllButton');
				blog('プロデュース: オーディション前に振り返り (SP ' + sp + ')');
				return true;
			}
			var rankVal = { f: 0, e: 1, d: 2, c: 3, b: 4, a: 5, s: 6 };
			var myRank = st.idolRank != null ? rankVal[st.idolRank] : null;
			// 未開放と、出場条件 (アイドルランク) を満たさないものを除き、最高レベルを狙う
			var cands = (st.auditions || []).filter(function (a) {
				if (a.locked) return false;
				if (a.level == null) return false;
				var m = /アイドルランク([A-Za-z])以上/.exec(a.condition || '');
				if (m && myRank != null && rankVal[m[1].toLowerCase()] > myRank) return false;
				return true;
			});
			cands.sort(function (a, b) { return (b.level - a.level) || (a.banner - b.banner); });
			var target = cands[0];
			if (!target || this.auditionSwipes >= 6) {
				// 出場できるものが無い / 見つからない週はレッスンタブへ戻る
				this.auditionWeekKey = this.weekKeyOf(st);
				this.auditionSwipes = 0;
				var tab = this.findButtonByTex(snap, 'tab_2_on_lesson_work.png');
				if (tab) {
					await __scProbe.tap(tab.center);
					blog('プロデュース: オーディションは見送り (条件を満たすものが無い)');
					return true;
				}
				return false;
			}
			if (target.visible) {
				await __scProbe.tap('decisionButton');
				this.auditionWeekKey = this.weekKeyOf(st);
				this.auditionSwipes = 0;
				blog('プロデュース: オーディション banner=' + target.banner +
					' Lv' + target.level + ' に出場');
				return true;
			}
			this.auditionSwipes++;
			await __scProbe.tap('arrowNext');
			return true;
		}

		// 「忘れるスキルを選択して下さい」ダイアログの行を読む。
		// 各スキル行の右に selectButton が並び、左のテキスト (名前/効果) から属性が分かる。
		// ダイアログが無ければ null、あれば [{center, attr}] (attr: 1 vo / 2 da / 3 vi / 0 属性なし)
		// ---- スキルツリー (依存グラフ) ----
		// 経路計画のために、ボードの幾何配置から隣接関係 (依存関係) を復元して
		// クラスに保存する。パネルは互い違い格子に並んでおり、隣接オフセットは
		// 実スナップの配置計測から (73,42) 斜め / (0,84) 縦。
		// 横 (146,0) は隣接ではない: 実スナップ skillboard5 で、取得済みの
		// 横隣パネルがあるのに gray のままのパネル (g5:3, g0:7) が確認された。
		// 斜め+縦のみのモデルで実スナップ2枚の全パネル状態と一致する。
		// 前提を満たしているか自体はゲームが white/gray で示すので、
		// ノードには state (acquired / ready / blocked) と locked も持たせる。
		// 戻り値は this.skillTree = { sp, nodes: [...], edges: {id: [id, ...]} }。
		/**
		 * @param {ScSkillBoard} board
		 * @returns {ScSkillTree | null}
		 */
		buildSkillTree(board) {
			if (!board || !board.panels) return this.skillTree;
			var nodes = board.panels.map(function (p) {
				return {
					id: p.id, group: p.group, index: p.index,
					type: p.type, iconId: p.iconId, cost: p.cost, gold: p.gold,
					locked: p.locked, state: p.state, center: p.center,
				};
			});
			// ズーム倍率の推定: 最近傍パネルとの距離の中央値 (既定ズームでは
			// 斜め・縦とも約 84)。オフセット判定をこの倍率で割って正規化する
			// ことで、縮小表示のスナップからでも同じグラフが得られる。
			var unit = 1;
			if (nodes.length >= 2) {
				var nn = nodes.map(function (n) {
					var best = Infinity;
					nodes.forEach(function (m) {
						if (m === n) return;
						var d = Math.hypot(m.center.x - n.center.x, m.center.y - n.center.y);
						if (d < best) best = d;
					});
					return best;
				}).sort(function (a, b) { return a - b; });
				var med = nn[Math.floor(nn.length / 2)];
				if (med > 0 && isFinite(med)) unit = med / 84;
			}
			function isNeighbor(a, b) {
				var dx = Math.abs(a.center.x - b.center.x) / unit;
				var dy = Math.abs(a.center.y - b.center.y) / unit;
				return (dx >= 70 && dx <= 76 && dy >= 40 && dy <= 44) || // 斜め
					(dx <= 4 && dy >= 82 && dy <= 86); // 縦
			}
			/** @type {Record<string, string[]>} */
			var edges = {};
			nodes.forEach(function (n) { edges[n.id] = []; });
			for (var i = 0; i < nodes.length; i++) {
				for (var j = i + 1; j < nodes.length; j++) {
					if (isNeighbor(nodes[i], nodes[j])) {
						edges[nodes[i].id].push(nodes[j].id);
						edges[nodes[j].id].push(nodes[i].id);
					}
				}
			}
			this.skillTree = { sp: board.sp, nodes: nodes, edges: edges };
			return this.skillTree;
		}

		/**
		 * @param {ScSnapshot} snap
		 * @returns {ScForgetRow[] | null}
		 */
		forgetSkillRows(snap) {
			var has = (snap.texts || []).some(function (t) {
				return typeof t.text === 'string' && t.text.indexOf('忘れるスキルを選択') !== -1;
			});
			if (!has) return null;
			var rows = (snap.buttons || []).filter(function (b) { return b.name === 'selectButton'; })
				.map(function (b) {
					var attr = 0;
					var cure = false;
					(snap.texts || []).forEach(function (t) {
						if (!t.center || Math.abs(t.center.y - b.center.y) > 60 ||
							t.center.x >= b.center.x) return;
						var s = t.text || '';
						if (s.indexOf('メンタルキュア') !== -1) cure = true;
						if (/Vocal|ボーカル/.test(s)) attr = 1;
						else if (/Dance|ダンス/.test(s)) attr = 2;
						else if (/Visual|ビジュアル/.test(s)) attr = 3;
					});
					return { center: b.center, attr: attr, cure: cure };
				});
			rows.sort(function (a, b) { return a.center.y - b.center.y; });
			return rows;
		}

		/**
		 * @param {ScProduceState} st
		 * @param {ScSnapshot} snap
		 * @returns {Promise<boolean>} 操作したら true
		 */
		async skillboardAction(st, snap) {
			var board = st.skillBoard;
			if (!board) return false;
			// 1) 忘れるスキル選択ダイアログが出ていたら、メンタルキュアを
			//    最優先で忘れ、無ければ mode 以外の属性のスキルを選ぶ
			var rows = this.forgetSkillRows(snap);
			if (rows) {
				var pick = null;
				rows.forEach(function (r) { if (!pick && r.cure) pick = r; });
				if (!pick) rows.forEach(function (r) { if (!pick && r.attr !== 0 && r.attr !== config.mode) pick = r; });
				if (!pick) rows.forEach(function (r) { if (!pick && r.attr === 0) pick = r; });
				if (pick) {
					await __scProbe.tap(pick.center);
					blog('プロデュース: 忘れるスキルに ' +
						(pick.cure ? 'メンタルキュア' :
							({ 0: '属性なし', 1: 'Vocal', 2: 'Dance', 3: 'Visual' })[pick.attr]) +
						' を選択 (mode=' + config.mode + ')');
					return true;
				}
				// 全部 mode のスキルしかないなら、取得自体をやめる
				await __scProbe.tap('cancelButton');
				blog('プロデュース: 忘れられるスキルが無いので取得をキャンセル');
				return true;
			}
			// 2) パネル選択中 (acquireButton が出ている) なら習得する
			var hasAcquire = (snap.buttons || []).some(function (b) { return b.name === 'acquireButton'; });
			if (hasAcquire) {
				await __scProbe.tap('acquireButton');
				blog('プロデュース: パネルを習得');
				return true;
			}
			// 3) ボードに入ったら最初に1回だけ縮小する。既定ズームではツリーが
			//    画面からはみ出し (実スナップ: 60枚中8枚が画面外)、画面外パネルの
			//    タップが操作範囲外になったり別のボタンに当たったりする。
			//    縮小1回で全パネルが画面に収まる。状態は画面遷移でリセット
			//    されるため、訪問ごとに押す (boardZoomed はボードを離れると戻る)。
			if (!this.boardZoomed) {
				this.boardZoomed = true;
				var hasZoomOut = (snap.buttons || []).some(function (b) { return b.name === 'zoomOutButton'; });
				if (hasZoomOut) {
					await __scProbe.tap('zoomOutButton');
					blog('プロデュース: スキルボードを縮小');
					return true;
				}
			}
			// 4) 候補パネルをタップして選択する (次 tick で acquireButton が出る)
			var sp = board.sp != null ? board.sp : 0;
			var specIconId = 10000 + config.mode; // 10001 vo / 10002 da / 10003 vi
			function priority(p) {
				var isSpecLive = p.type === 'live' && p.iconId === specIconId;
				if (st.season != null && st.season >= 3) {
					if (p.type === 'limit') return 0;
					if (isSpecLive) return 1;
					if (p.type === 'live') return 2;
					return 3;
				}
				if (isSpecLive) return 0;
				if (p.type === 'limit') return 1;
				if (p.type === 'live') return 2;
				return 3;
			}
			// 開放できるのは white (前提を満たした) パネルだけ。gray (前提未達) や
			// 取得済み (オーバーレイなし) を叩いても acquireButton は出ず、
			// 次 tick でも同じパネルが選ばれて叩き続けることになる。
			var cands = board.panels.filter(function (p) {
				return p.white && !p.locked && p.cost != null && p.cost <= sp && p.onScreen;
			});
			cands.sort(function (a, b) {
				return (priority(a) - priority(b)) ||
					((b.gold ? 1 : 0) - (a.gold ? 1 : 0)) || (a.cost - b.cost);
			});
			var target = cands[0];
			if (!target) {
				await __scProbe.tap('backButton');
				blog('プロデュース: 振り返り終了 (取得できるパネルなし)');
				return true;
			}
			await __scProbe.tap(target.center);
			blog('プロデュース: パネル選択 ' + target.icon + ' (SP ' + target.cost + ')');
			return true;
		}
	}
	/** @type {Produce} */
	var produce = new Produce();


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
		// ticks を 0 に戻すので、tick 番号を錨にする Produce 側のクールダウンも
		// 合わせてリセットする (残すと再開後に ticks が追いつくまで沈黙する)
		produce.lastActTick = -99;
		produce.boardZoomed = false; // 再開時はボードの縮小状態が不明なため押し直す
		S.stopReason = null;
		S.timer = setInterval(loop, config.pollMs);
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
		if (S.timer) { clearInterval(S.timer); S.timer = null; }
		S.stopReason = reason || '手動停止';
		blog('停止: ' + S.stopReason + ' (ticks ' + S.ticks + ')');
		renderBadge();
		return status();
	}
	/** @returns {ScAutoStatus} */
	function status() {
		return {
			version: VERSION,
			running: S.running,
			ticks: S.ticks,
			elapsedMin: S.startedAt
				? Math.round((now() - S.startedAt) / 600) / 100 : 0,
			stopReason: S.stopReason,
			config: Object.assign({}, config),
			produceSnaps: Object.keys(produce.snaps).filter(function (k) { return !!produce.snaps[k]; }),
			produceState: produce.state,
			skillTree: produce.skillTree ? {
				panels: produce.skillTree.nodes.length,
				edges: Object.keys(produce.skillTree.edges).reduce(function (a, k) {
					return a + produce.skillTree.edges[k].length;
				}, 0) / 2,
			} : null,
			log: S.log.slice(-20),
		};
	}

	// ------------------------------------------------------------ バッジ UI
	var badge = null;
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
		produceState: function (snapOrSnaps) { return produce.produceState(snapOrSnaps); },
		produce: produce,
		talkDb: talkDb,
	};
	window.__scProbe.__scAuto = window.__scAuto;

	renderBadge();
})();
