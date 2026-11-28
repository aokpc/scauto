// ==UserScript==
// @name         sc-halo
// @namespace    local.sc-halo
// @version      0.1.0
// @description  say "Halo"編のプロデュース実行本体 (haloState + 週間スケジュール/合同練習/オーディション/ライブ/成長の自動実行)。sc-probe の後に読み込むこと。
// @match        https://shinycolors.enza.fun/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

/// <reference path="./sc-probe.d.ts" />
/// <reference path="./sc-halo.d.ts" />

(function () {
	'use strict';
	if (typeof window !== 'undefined' && window.__scHalo) return;
	// unsafeWindow がある環境 (Tampermonkey) ではページ側 window を使う。
	// この代入は var の巻き上げに依存するため var のままにする (意図的)。
	if (typeof unsafeWindow !== 'undefined') { var window = unsafeWindow; } else { var window = globalThis.window; }

	const VERSION = '0.1.0';

	// プローブに文脈が無ければ Halo 用を追加する (sc-auto 登録済みなら何もしない)。
	// 判定は haloState の構造判定が主で、文脈は表示・相互運用のための補助。
	(function registerContexts() {
		const probe = window.__scProbe;
		if (!probe || !Array.isArray(probe.contexts) || typeof probe.setContexts !== 'function') return;
		const need = [
			{ name: 'halo', priority: 0, conditions: [{ path: '/produce' }, { image: 'produce_header_sixth_base.png' }] },
		];
		const have = new Set(probe.contexts.map((c) => c && c.name));
		const add = need.filter((c) => !have.has(c.name));
		if (add.length) { try { probe.setContexts(probe.contexts.concat(add)); } catch (e) { /* noop */ } }
	})();

	/** @type {ScHaloConfig} */
	const config = {
		pollMs: 700,
		maxMinutes: 240,
		autoMaxMinutes: 0, // sc-auto 起動時の maxMinutes (0 = 自分の maxMinutes)
		mode: 2, // 1=Vocal / 2=Dance / 3=Visual (特化属性)
		troubleRest: 8, // トラブル率がこれを超えたら休む (%)
		auditionMinRate: 90, // オーディションを受ける最低成功率 (%)
		spec2000: false, // 特化2000 目標 (B) ロジックを使うか
		valueTargets: { spec: 1000, other: 700, mental: 500 }, // 成長の基準値 (sc-step と同値): 現在値がこれ以上では pt 温存ルールが働く (値・上限の制限ではない)
		reservePt: 200, // 基準値以上の属性は、その pt 残量がこれ未満になったら強化をやめる
		sogoTarget: 3, // spec2000: 総合能力強化練習の目標回数 (2〜4)。S2 の集め目安と連動
	};

	/** @type {ScHaloState} */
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
		liveConsole().log('[sc-halo] ' + line.msg);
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

	const FACILITY_NAMES = ['vocalLesson', 'danceLesson', 'visualLesson', 'radioWork', 'talkWork', 'magazineWork'];
	const PT_TYPES = ['vocal', 'dance', 'visual', 'mental', 'unity']; // 歌唱力/安定感/表現力/集中力/団結力
	const GENRE_JA = { 1: 'ボーカル', 2: 'ダンス', 3: 'ビジュアル' };
	const ADVICE_JA = { 1: 'ボーカルアドバイス', 2: 'ダンスアドバイス', 3: 'ビジュアルアドバイス' };
	// 総合向きアイドルの姓 (勧誘画面の名前表記は「姓 名（ふりがな）」のため姓で照合する)
	const SOGO_FAMILY = ['白瀬', '杜野', '黛', '七草', '郁田'];
	const PRACTICE_GENRE = { '歌唱力': 1, '安定感': 2, '表現力': 3 }; // 合同練習の強化練習名 → ジャンル
	const num = (t) => {
		if (t == null) return null;
		const v = parseInt(String(t).replace(/[,，]/g, ''), 10);
		return Number.isNaN(v) ? null : v;
	};

	/**
	 * Halo のスナップショットから状態を読む (例外を投げない)。
	 * @param {ScSnapshot} snap
	 * @returns {ScHaloSnapshotState}
	 */
	function haloState(snap) {
		/** @type {ScHaloSnapshotState} */
		const st = {
			screen: null, season: null, weeksLeft: null, camp: false, live: false,
			fans: null, advice: null,
			facilities: [], selectedSlot: null, troubleRate: null, promise: null,
			jointAvailable: false, jointBtnCenter: null, auditionUnlocked: false, jointCards: [], jointEfficiency: null,
			audition: null, auditionList: null, liveRows: [], challengeCenter: null, cancelCenter: null, growth: null, sp: null,
			inviteCandidates: [], removeBtnCenters: [],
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

		// ヘッダー (シーズン / 合宿 / ライブ / 残り週)
		for (const img of images) {
			const m = /^sixth_season_0(\d)(_camp|_live)?\.png$/.exec((img && img.file) || '');
			if (m) {
				st.season = parseInt(m[1], 10);
				st.camp = m[2] === '_camp';
				st.live = m[2] === '_live';
				break;
			}
		}
		for (const img of images) {
			const m = /^text_week_(\d+)\.png$/.exec((img && img.file) || '');
			if (m) { st.weeksLeft = parseInt(m[1], 10); break; }
		}
		// アドバイス所持数: ヘッダー (y=58) の 'xN' ×9 を x 昇順に読む。
		// 並び順とアドバイス種別の対応は未確定 (入手元仮説の検証用に変化を blog へ残す)
		{
			const adv = texts.filter((t) => t.center && t.center.y > 45 && t.center.y < 75 && t.center.x > 550 && t.center.x < 850 && /^x\d+$/.test(t.text || ''))
				.sort((a, b) => a.center.x - b.center.x);
			if (adv.length) st.advice = adv.map((t) => parseInt(t.text.slice(1), 10));
		}

		// 画面判定 (重なる画面から順に)
		if (texts.some((t) => t.text === 'チーム編集')) {
			st.screen = 'teamEdit';
		} else if (texts.some((t) => t.text === 'チーム情報') && hasImg('unit_member_base.png')) {
			st.screen = 'teamInfo';
		} else if (hasImg('produce_invitation_team_base.png')) {
			st.screen = 'invite';
			// 候補一覧: 画面下部の character_profile_footer/NNN.png (NNN = キャラ番号)。
			// 勧誘済みは produce_invitation_label_invited.png が近傍に出て、選択中は
			// character_profile_select_frame.png が重なる (2026-11-24 実機 halo-61 で確認)
			const footers = images.filter((i) => i && i.center && /character_profile_footer\/(\d+)\.png$/.test(i.file || ''));
			const invitedImgs = images.filter((i) => i && i.file === 'produce_invitation_label_invited.png' && i.center);
			const frameImg = images.find((i) => i && i.file === 'character_profile_select_frame.png' && i.center);
			st.inviteCandidates = footers.map((f) => {
				const m = /character_profile_footer\/(\d+)\.png$/.exec(f.file || '');
				return {
					chara: m ? parseInt(m[1], 10) : null,
					center: f.center,
					invited: invitedImgs.some((v) => Math.abs(v.center.x - f.center.x) < 60 && Math.abs(v.center.y - f.center.y) < 60),
					selected: !!(frameImg && Math.abs(frameImg.center.x - f.center.x) < 60 && Math.abs(frameImg.center.y - f.center.y) < 60),
				};
			}).sort((a, b) => a.center.x - b.center.x);
		} else if (hasImg('confirm_auto_concert_pop_base_sixth.png') && buttons.some((b) => b && b.texture && b.texture.indexOf('challenge_button.png') >= 0)) {
			// ライブ挑戦確認ポップアップ。リスト本体が無い状態で開くことがあり、
			// home と誤判定すると裏の produceButton を押し続けて止まる (2026-11-24 実機)
			st.screen = 'liveConfirm';
		} else if (hasImg('confirm_auto_concert_pop_base_sixth.png')) {
			// ライブ詳細ポップアップ (challenge が無く、閉じるだけの画面)
			st.screen = 'liveDetail';
		} else if (hasImg('sixth_auto_concert_list_concert_base.png')) {
			st.screen = 'liveSelect';
		} else if (hasBtn('nextButton') && images.some((i) => i && /auto_concert_result/.test(i.file || ''))) {
			st.screen = 'result';
		} else if (hasBtn('btnDecide') || hasBtn('btnNext')) {
			st.screen = 'ending';
		} else if (hasImg('joint_practice_carousel_base.png')) {
			st.screen = 'jointPractice';
		} else if (hasImg('audition_carousel_content_base_audition.png') || hasImg('audition_carousel_content_base_live.png')) {
			st.screen = 'audition';
		} else if (buttons.some((b) => b && b.name === 'plusButton') && texts.some((t) => /＋10$/.test(t.text || ''))) {
			st.screen = 'growth';
		} else if (images.some((i) => i && /^action_table_action_button_\d\.png$/.test(i.file || ''))) {
			st.screen = 'schedule';
		} else if (hasBtn('produceButton') && hasImg('produce_header_sixth_base.png')) {
			st.screen = 'home';
		}

		if (st.screen === 'result') {
			// ファン数: 結果画面右側の累計表示
			const t = textNear(1026, 358, 70, 25);
			if (t && /[0-9]/.test(t.text)) st.fans = num(t.text);
		}

		if (st.screen === 'schedule') {
			const cards = [];
			for (const img of images) {
				const m = /^action_table_action_button_(\d)\.png$/.exec((img && img.file) || '');
				if (m && img.center) cards.push({ slot: parseInt(m[1], 10), center: img.center, path: img.path });
			}
			cards.sort((a, b) => a.slot - b.slot);
			st.facilities = cards.map((c) => {
				let lv = null;
				for (const img of images) {
					const m = /^action_table_place_level_(\d+)\.png$/.exec((img && img.file) || '');
					if (m && img.center && Math.abs(img.center.x - c.center.x) < 80 && img.center.y < c.center.y + 30) lv = parseInt(m[1], 10);
				}
				// 約束マーカー (スケジュール): promise_icon_s.png が履行対象の施設
				// ボタンのサブツリー内・左上に出る (wing と同じ判定)
				const promise = images.some((im) => {
					if (!im || im.file !== 'promise_icon_s.png') return false;
					if (typeof im.path === 'string' && typeof c.path === 'string' &&
						im.path.indexOf(c.path + '/') === 0) return true;
					if (!im.center) return false;
					const pdx = im.center.x - c.center.x;
					const pdy = im.center.y - c.center.y;
					return pdx >= -110 && pdx <= 0 && pdy >= -90 && pdy <= 0;
				});
				return { slot: c.slot, name: FACILITY_NAMES[c.slot - 1] || null, lv, center: c.center, promise };
			});
			const promisedFac = st.facilities.find((f) => f.promise);
			if (promisedFac) st.promise = { target: promisedFac.name, screen: 'schedule' };
			// 選択中: action_table_base_N.png の N がそのまま選択スロット
			for (const img of images) {
				const m = /^action_table_base_(\d)\.png$/.exec((img && img.file) || '');
				if (m) { st.selectedSlot = parseInt(m[1], 10); break; }
			}
			// トラブル率: trouble_rate_base.png 付近の数字 %
			const tb = images.find((i) => i && i.file === 'trouble_rate_base.png' && i.center);
			if (tb) {
				const t = textNear(tb.center.x, tb.center.y + 40, 60, 45);
				if (t) st.troubleRate = num(t.text);
			}
			// 合同練習ボタン (左下 (115,457)) と オーディションタブの解放状態
			const jb = buttons.find((b) => b && b.center && Math.abs(b.center.x - 115) < 30 && Math.abs(b.center.y - 457) < 30);
			if (jb) { st.jointAvailable = true; st.jointBtnCenter = jb.center; }
			st.auditionUnlocked = !hasImg('tab_3_lock_audition_live.png')
				&& (hasImg('tab_3_on_audition_live.png') || hasImg('tab_3_off_audition_live.png'));
		}

		if (st.screen === 'home') {
			// 約束マーカー (ホーム): icon_promise_l.png は履行週にだけ出て、履行対象の
			// ボタンに重なる (休み→btnRest、レッスン→produceButton)。wing と同じく
			// 重なり面積が最大のボタンを対象とする
			const pImg = images.find((i) => i && i.file === 'icon_promise_l.png' && i.bounds);
			if (pImg) {
				let pBest = null, pArea = 0;
				for (const b of buttons) {
					if (!b || !b.bounds) continue;
					if (b.name !== 'produceButton' && b.name !== 'btnRest') continue;
					const ox = Math.min(pImg.bounds.x + pImg.bounds.width, b.bounds.x + b.bounds.width) - Math.max(pImg.bounds.x, b.bounds.x);
					const oy = Math.min(pImg.bounds.y + pImg.bounds.height, b.bounds.y + b.bounds.height) - Math.max(pImg.bounds.y, b.bounds.y);
					if (ox > 0 && oy > 0 && ox * oy > pArea) { pArea = ox * oy; pBest = b.name; }
				}
				if (pBest) st.promise = { target: pBest, screen: 'home' };
			}
		}

		if (st.screen === 'teamEdit') {
			// 離脱ボタン (P アイドルには付かない)。残りメンバー数 = ボタン数
			st.removeBtnCenters = buttons.filter((b) => b && b.name === 'memberRemoveButton' && b.center).map((b) => b.center);
		}

		if (st.screen === 'jointPractice') {
			// カルーセルのカード (base ボタン)。タップで回転し、中央 (x≈682) が選択対象
			const cards = buttons.filter((b) => b && b.name === 'base' && b.texture && b.texture.indexOf('joint_practice_carousel_content_base') >= 0 && b.center);
			const shortages = images.filter((i) => i && i.file === 'joint_practice_carousel_lesson_card_shortage_label.png' && i.center);
			let centerCard = null, cd = 1e9;
			for (const c of cards) { const d = Math.abs(c.center.x - 682); if (d < cd) { cd = d; centerCard = c; } }
			st.jointCards = cards.map((c) => {
				// カード名: カード上方の「○○強化 練習」/「○○効率相談」テキスト
				let name = null, genre = null;
				for (const t of texts) {
					if (!t.center) continue;
					if (Math.abs(t.center.x - c.center.x) > 120 || t.center.y < c.center.y - 130 || t.center.y > c.center.y - 20) continue;
					const m = /(歌唱力|安定感|表現力)強化/.exec(t.text || '');
					if (m) { name = t.text.replace(/\s+/g, ''); genre = PRACTICE_GENRE[m[1]]; break; }
					if (/効率相談/.test(t.text || '')) { name = t.text.replace(/\s+/g, ''); }
					if (/総合/.test(t.text || '')) { name = t.text.replace(/\s+/g, ''); break; }
				}
				if (genre == null && !name) {
					// 名前が読めたカード (強化練習 / 効率相談) は名前で確定。
					// 読めなかった場合だけジャンル画像で判定する
					// (効率相談カードにもジャンル画像が付くため、画像を優先すると誤判定する)
					for (const img of images) {
						const m = /^joint_practice_carousel_genre_(vocal|dance|visual)\.png$/.exec((img && img.file) || '');
						if (m && img.center && Math.abs(img.center.x - c.center.x) < 120 && Math.abs(img.center.y - c.center.y) < 130) {
							genre = { vocal: 1, dance: 2, visual: 3 }[m[1]];
							break;
						}
					}
				}
				const shortage = shortages.some((s) => Math.abs(s.center.x - c.center.x) < 100 && s.center.y > c.center.y + 40 && s.center.y < c.center.y + 140);
				return { genre, name, center: c.center, shortage, isCenter: c === centerCard };
			});
			// 練習効率 (「練習効率 58%」テキスト。完成度で変動する)
			for (const t of texts) {
				const m = /練習効率\s*(\d+)%/.exec(t.text || '');
				if (m) { st.jointEfficiency = parseInt(m[1], 10); break; }
			}
		}

		if (st.screen === 'audition') {
			// 中央候補の成功率: '％' のうち x がカルーセル中央 (682) に最も近いもの
			let rate = null, bd = 1e9;
			for (const t of texts) {
				if (t.text === '％' && t.center) {
					const d = Math.abs(t.center.x - 682);
					if (d < bd) {
						const n = textNear(t.center.x - 45, t.center.y, 55, 12);
						if (n) { bd = d; rate = num(n.text); }
					}
				}
			}
			// 中央候補のジャンル画像
			let genre = null; bd = 1e9;
			for (const img of images) {
				const m = /^audition_carousel_content_genre_(vocal|dance|visual)\.png$/.exec((img && img.file) || '');
				if (m && img.center) {
					const d = Math.abs(img.center.x - 682);
					if (d < bd) { bd = d; genre = { vocal: 1, dance: 2, visual: 3 }[m[1]]; }
				}
			}
			// 中央候補カードの中心 (一覧パネルを開くタップ先)
			let center = null; bd = 1e9;
			for (const img of images) {
				if ((img.file === 'audition_carousel_content_base_audition.png' || img.file === 'audition_carousel_content_base_live.png') && img.center) {
					const d = Math.abs(img.center.x - 682);
					if (d < bd) { bd = d; center = img.center; }
				}
			}
			st.audition = { genre, successRate: rate, center };
			// オーディション一覧パネル (中央カードを押すと開く): 行ごとに
			// 成功率・ファン・pt (左から Vo/Da/Vi/…の順)・選択ボタンを読む。
			// 行のグルーピングは audition_up_list_base.png のパス (.../{行}/2/0/0) で行う
			if (hasImg('audition_up_list_base.png')) {
				const rowKeys = [];
				for (const img of images) {
					if (img.file === 'audition_up_list_base.png' && img.path) {
						const parts = String(img.path).split('/');
						if (parts.length > 3) {
							const k = parts.slice(0, -3).join('/');
							if (!rowKeys.includes(k)) rowKeys.push(k);
						}
					}
				}
				const rows = [];
				for (const k of rowKeys) {
					const inRow = (n) => n && n.path && n.path.indexOf(k + '/') === 0;
					const rImgs = images.filter(inRow);
					const rTexts = texts.filter(inRow);
					const rBtns = buttons.filter(inRow);
					const bannerImg = rImgs.find((i) => /banner\/\d+\.jpg/.test(i.file || ''));
					const genreImg = rImgs.find((i) => /^audition_carousel_content_genre_(vocal|dance|visual)\.png$/.test(i.file || ''));
					const gm = genreImg ? /genre_(vocal|dance|visual)/.exec(genreImg.file) : null;
					const pct = rTexts.find((t) => t.text === '％' && t.center);
					let successRate = null, fans = null;
					if (pct) {
						const n = rTexts.filter((t) => t.center && /^\d+$/.test(t.text) && Math.abs(t.center.x - (pct.center.x - 45)) < 55 && Math.abs(t.center.y - pct.center.y) <= 12)
							.sort((a, b) => Math.abs(a.center.x - (pct.center.x - 45)) - Math.abs(b.center.x - (pct.center.x - 45)))[0];
						if (n) successRate = num(n.text);
						const f = rTexts.filter((t) => t.center && /^[\d,]+$/.test(t.text) && t.center.x >= 740 && t.center.x <= 860 && Math.abs(t.center.y - pct.center.y) <= 18)[0];
						if (f) fans = num(f.text);
					}
					const pts = [];
					const ptLabels = rTexts.filter((t) => t.text === 'pt' && t.center).sort((a, b) => a.center.x - b.center.x);
					for (const lb of ptLabels) {
						const n = rTexts.filter((t) => t.center && /^\d+$/.test(t.text) && Math.abs(t.center.x - (lb.center.x - 24)) < 12 && Math.abs(t.center.y - lb.center.y) <= 6)
							.sort((a, b) => Math.abs(a.center.x - (lb.center.x - 24)) - Math.abs(b.center.x - (lb.center.x - 24)))[0];
						pts.push(n ? num(n.text) : null);
					}
					const selBtn = rBtns.find((b) => b.name === 'selectButton' && b.center);
					const selImg = rImgs.find((i) => i.file === 'select_audition_button.png' && i.center);
					rows.push({
						banner: bannerImg ? bannerImg.file : '',
						genre: gm ? { vocal: 1, dance: 2, visual: 3 }[gm[1]] : null,
						successRate, fans, pts,
						selectCenter: selBtn ? selBtn.center : null,
						selectImgCenter: selImg ? selImg.center : null,
					});
				}
				rows.sort((a, b) => ((a.selectImgCenter && a.selectImgCenter.y) || 0) - ((b.selectImgCenter && b.selectImgCenter.y) || 0));
				st.auditionList = rows;
			}
		}

		if (st.screen === 'liveSelect') {
			const rows = buttons.filter((b) => b && b.name === 'base' && b.texture && b.texture.indexOf('sixth_auto_concert_list_concert_base') >= 0 && b.center)
				.sort((a, b) => a.center.y - b.center.y);
			const frame = images.find((i) => i && i.file === 'auto_concert_choice_frame.png' && i.center);
			st.liveRows = rows.map((r) => {
				let genre = null;
				for (const t of texts) {
					if (!t.center) continue;
					if (Math.abs(t.center.x - r.center.x) > 200 || t.center.y < r.center.y - 90 || t.center.y > r.center.y - 5) continue;
					const m = /～(Vocal|Dance\+?|Visual)～/.exec(t.text || '');
					if (m) { genre = m[1].indexOf('Dance') === 0 ? 2 : (m[1] === 'Vocal' ? 1 : 3); break; }
				}
				return { genre, center: r.center, selected: !!(frame && Math.abs(frame.center.y - r.center.y) < 40) };
			});
			const ch = buttons.find((b) => b && b.texture && b.texture.indexOf('challenge_button.png') >= 0 && b.center);
			st.challengeCenter = ch ? ch.center : { x: 657, y: 567 };
		}

		if (st.screen === 'liveConfirm') {
			const ch = buttons.find((b) => b && b.texture && b.texture.indexOf('challenge_button.png') >= 0 && b.center);
			st.challengeCenter = ch ? ch.center : { x: 657, y: 566 };
		}

		if (st.screen === 'liveDetail') {
			const ca = buttons.find((b) => b && b.texture && b.texture.indexOf('cancel_button.png') >= 0 && b.center);
			st.cancelCenter = ca ? ca.center : { x: 568, y: 566 };
		}

		if (st.screen === 'growth') {
			// sc-step と同型の成長画面 (行・コスト・現在値/上限は STEP と同じ座標系)
			const bal = texts.filter((t) => t.center && t.center.y > 45 && t.center.y < 75 && /^[0-9][0-9,]*$/.test(t.text || ''))
				.sort((a, b) => a.center.x - b.center.x);
			const pts = bal.length >= 5 ? bal.slice(0, 5).map((t) => num(t.text)) : null;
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
					let best = null, bd2 = 1e9;
					for (const b of buttons) {
						if (!b || b.name !== name || !b.center) continue;
						const d = Math.abs(b.center.x - bx) + Math.abs(b.center.y - btnY);
						if (d < bd2) { bd2 = d; best = b; }
					}
					return bd2 < 90 ? best : null;
				};
				const plus = findBtn('plusButton', colRight ? 992 : 476);
				const max = findBtn('maxButton', colRight ? 1032 : 516);
				let count = null;
				for (const t2 of texts) {
					const mm = /^(\d+)回$/.exec(t2.text || '');
					if (mm && t2.center && Math.abs(t2.center.y - t.center.y) < 12 && t2.center.x > t.center.x && t2.center.x < t.center.x + 330) count = parseInt(mm[1], 10);
				}
				const costTexts = texts.filter((t2) => t2.center && t2.center.y > t.center.y + 30 && t2.center.y < t.center.y + 62)
					.sort((a, b) => a.center.x - b.center.x);
				const costs = [];
				const xs = colRight ? [635, 736, 830, 924, 1023] : [119, 220, 314, 408, 507];
				for (const x of xs) {
					// 最も近いテキストを取る: 最下段 (メンタル) 行のコスト帯は下部ステータスバーの
					// 現在値行と重なり、x 昇順の最初のヒットだとステータス値を拾ってしまう
					let ct = null, bd2 = 1e9;
					for (const t2 of costTexts) {
						const d = Math.abs(t2.center.x - x);
						if (d < bd2) { bd2 = d; ct = t2; }
					}
					costs.push(ct && bd2 < 45 && ct.text !== '-' ? num(ct.text) : null);
				}
				rows.push({ attr: attrName, cap: isCap, label: t.text, count, costs, plusCenter: plus ? plus.center : null, maxCenter: max ? max.center : null });
			}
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

	class Halo {
		constructor() {
			/** @type {ScHaloSnapshotState | null} */
			this.state = null;
			this.restPending = false;
			this.actedKey = '';
			this.actTick = -99;
			this.homeActTick = -99;
			this.growthKey = '';
			this.staged = false;
			this.acquireTries = 0;
			this.jointKey = '';
			this.auditionKey = '';
			this.promiseKey = '';
			this.knownTroubleRate = null;
			this.gatherDone = false;
			this.gatherKey = '';
			this.released = false;
			this.releasing = false;
			this.releaseKey = '';
			this.releaseTicks = 0;
			this.audListKey = '';
			this.audListDone = '';
			this.audPicked = '';
			this.audPickTick = -99;
			this.audScrollKey = '';
			this.audScrollCount = 0;
			this.audScrollTick = -99;
			this.audScan = 0;
			this.inviteKey = '';
			this.inviteTick = -99;
			this.inviteScrollTick = -99;
			this.inviteScrollKey = '';
			this.inviteScrollCount = 0;
			/** @type {Set<number>} */
			this.inviteDone = new Set();
			this.liveStageKey = '';
			this.liveTapTick = -99;
			/** @type {string | null} */
			this.lastAdvice = null;
		}
		weekKey(st) {
			return (st && st.season != null ? st.season : '?') + '-' + (st && st.weeksLeft != null ? st.weeksLeft : (st && st.live ? 'L' : '?'));
		}
		/** @param {ScSnapshot} snap */
		async tick(snap) {
			const st = haloState(snap);
			this.state = st;
			if (st.troubleRate != null) this.knownTroubleRate = st.troubleRate;
			const key = this.weekKey(st);
			// アドバイス所持数の変化を記録する (入手元は未確定の仮説:
			// レッスンでは増えず施設にいるアイドル由来らしい、の検証用)
			if (st.advice) {
				const cur = st.advice.join(',');
				if (this.lastAdvice != null && this.lastAdvice !== cur) {
					blog('アドバイス変化: [' + this.lastAdvice + '] → [' + cur + '] (シーズン' + st.season + ' 残り' + st.weeksLeft + '週)');
				}
				this.lastAdvice = cur;
			}
			// Halo の操作は /produce の画面だけ (ホームのダイアログ等は sc-auto に任せる)
			if (!snap.scene || snap.scene.path !== '/produce') return false;
			const texts = texts0(snap);
			const buttons = snap.buttons || [];
			const images = snap.images || [];
			const hasBtn = (name) => buttons.some((b) => b && b.name === name);

			// --- ダイアログ先行処理 ---
			// 成長ロック (シーズン1) のダイアログは無名ボタン (568,381) で閉じる。
			// 判定は文言テキストで行う: skill_panel_lock.png はホーム画面の
			// スキルパネルにも常時表示されるため、画像だけでは誤判定する (2026-11-24 実機で確認)
			if (texts.some((t) => t.indexOf('成長はシーズン２から解放されます') >= 0)) {
				try { await probe().tap({ x: 568, y: 381 }); } catch (e) { /* noop */ }
				blog('ダイアログ: 成長ロックを閉じる');
				return true;
			}
			// シーズン終了ダイアログ (はづき) は btnOk
			if (hasBtn('btnOk')) {
				try { await probe().tap('btnOk'); } catch (e) { /* noop */ }
				blog('ダイアログ: シーズン終了を確認');
				return true;
			}
			// プロデュースクリア報酬は OK (568,549)
			if (texts.some((t) => t.indexOf('プロデュースクリア報酬') >= 0)) {
				try { await probe().tap({ x: 568, y: 549 }); } catch (e) { /* noop */ }
				blog('ダイアログ: クリア報酬を確認');
				return true;
			}
			// 再抽選の注意ダイアログは okButton で閉じるだけ (再抽選はしない)
			if (texts.some((t) => t.indexOf('再抽選') >= 0) && hasBtn('okButton')) {
				try { await probe().tap('okButton'); } catch (e) { /* noop */ }
				blog('ダイアログ: 再抽選の注意を閉じる');
				return true;
			}
			// 招待を見送った後の確認ダイアログは文言で判定する: 土台の勧誘画面が
			// ツリーに残るため screen は 'invite' のまま変わらない (2026-11-24 実機で確認)。
			// 肯定ボタンは terminate_cancel_button。再開ダイアログの同名ボタン
			// (y=561) と区別するため y<450 のものだけを押す
			if (texts.some((t) => t.indexOf('勧誘せずに終了しますか') >= 0)) {
				const term = buttons.find((b) => b && b.texture && b.texture.indexOf('terminate_cancel_button') >= 0 && b.center && b.center.y < 450);
				if (term) {
					try { await probe().tap(term.center); } catch (e) { /* noop */ }
					blog('招待: 見送りを確定する');
					return true;
				}
			}
			// 勧誘の確認ダイアログ (「○○をチームメンバーに勧誘しますか？」) は
			// decision_button テクスチャの肯定ボタンで確定する。スケジュール等の
			// decisionButton (y=589) と区別するため y<450 のものだけを押す
			if (texts.some((t) => t.indexOf('勧誘確認') >= 0 || t.indexOf('チームメンバーに勧誘しますか') >= 0)) {
				const dec = buttons.find((b) => b && b.texture && b.texture.indexOf('decision_button') >= 0 && b.center && b.center.y < 450);
				if (dec) {
					try { await probe().tap(dec.center); } catch (e) { /* noop */ }
					blog('招待: 勧誘を確定する');
					return true;
				}
			}
			// 成長確認ダイアログ (習得する→確認) が開いていたら確定する
			if (texts.some((t) => t === '成長確認')) {
				try { await probe().tap({ x: 657, y: 564 }); } catch (e) { /* noop */ }
				this.staged = false;
				this.acquireTries = 0;
				blog('成長: 確認ダイアログで習得を確定');
				return true;
			}
			// フェスアイドル誕生の確認ダイアログ
			if (hasBtn('birthButton')) {
				return;
				try { await probe().tap('birthButton'); } catch (e) { /* noop */ }
				blog('終了: フェスアイドルの誕生を確定');
				return true;
			}
			// 同ダイアログで確定ボタンが無名 (fes_idol_decide テクスチャ) の場合。
			// 終了画面本体の btnDecide (y=589) と区別するため y<500 に限る
			// (2026-11-25 実機 halo-68: 名前付き birthButton が無く、btnDecide を
			// ダイアログ裏で押し続けて止まった)
			if (texts.some((t) => t.indexOf('フェスアイドル誕生確認') >= 0 || t.indexOf('誕生させますか') >= 0)) {
				const dec = buttons.find((b) => b && b.texture && b.texture.indexOf('fes_idol_decide') >= 0 && b.center && b.center.y < 500);
				if (dec) {
					try { await probe().tap(dec.center); } catch (e) { /* noop */ }
					blog('終了: フェスアイドルの誕生を確定');
					return true;
				}
			}
			// --- チーム離脱確認ダイアログ (離脱操作中のみ確定する) ---
			if (this.releasing && texts.some((t) => t.indexOf('離脱させますか') >= 0)) {
				const leave = buttons.find((b) => b && b.texture && b.texture.indexOf('temporary_unit_leave_button.png') >= 0 && b.center);
				if (leave) {
					try { await probe().tap(leave.center); } catch (e) { /* noop */ }
					blog('チーム編集: 離脱を確定');
					return true;
				}
			}
			// --- 約束コミュの二択 (いいよ / ごめん) ---
			// お休みは無条件で受ける。トラブル率 > 0% (直近のスケジュールで
			// 判明している場合) は断る。それ以外は特化施設の約束なら受け、
			// 他は断る。提案文に特化名が含まれるかで判定し、
			// 判定できなければ断る側に倒す
			if (hasBtn('fast4Button') && texts.indexOf('いいよ') >= 0 && texts.indexOf('ごめん') >= 0) {
				const specJa = GENRE_JA[config.mode];
				const isRest = texts.some((t) => t.indexOf('お休み') >= 0);
				const trouble = this.knownTroubleRate;
				if (isRest) {
					try { await probe().tap({ x: 212, y: 217 }); } catch (e) { /* noop */ }
					blog('約束: お休みは無条件で受ける');
				} else if (trouble != null && trouble > 0) {
					try { await probe().tap({ x: 912, y: 217 }); } catch (e) { /* noop */ }
					blog('約束: トラブル率 ' + trouble + '% → 断る');
				} else if (texts.some((t) => t.indexOf(specJa) >= 0)) {
					try { await probe().tap({ x: 212, y: 217 }); } catch (e) { /* noop */ }
					blog('約束: 特化 (' + specJa + ') の約束を受ける');
				} else {
					try { await probe().tap({ x: 912, y: 217 }); } catch (e) { /* noop */ }
					blog('約束: 特化でない約束を断る');
				}
				return true;
			}

			if (!st.screen) {
				// フェスアイドルのカード画面など okButton だけの画面は閉じる
				if (hasBtn('okButton')) { try { await probe().tap('okButton'); } catch (e) { /* noop */ } return true; }
				// コミュ送り: sc-auto が止まっていると進まない場面があるためのフォールバック
				if (hasBtn('fast4Button') || (snap.texts || []).length) { try { await probe().tap({ x: 1100, y: 30 }); } catch (e) { /* noop */ } }
				return false;
			}
			// ホームに重なるプロデュース目標パネルは、名前なし (テクスチャのみ) の
			// 閉じボタンで閉じる。名前判定だけでは閉じられず、裏の produceButton を
			// 押し続けてしまう (2026-11-24 実機で確認)
			if (st.screen === 'home' && images.some((i) => i && i.file === 'produce_goal_base.png')) {
				const close = buttons.find((b) => b && b.texture && b.texture.indexOf('close_button.png') >= 0 && b.center);
				if (close) { try { await probe().tap(close.center); } catch (e) { /* noop */ } return true; }
				if (hasBtn('closeButton')) { try { await probe().tap('closeButton'); } catch (e) { /* noop */ } return true; }
			}
			// その他のホーム上のダイアログは closeButton で閉じる
			if (st.screen === 'home' && hasBtn('closeButton')) {
				try { await probe().tap('closeButton'); } catch (e) { /* noop */ }
				return true;
			}
			if (st.screen !== 'invite') { this.inviteKey = ''; this.inviteDone.clear(); }
			if (st.screen !== 'audition') this.audScan = 0;
			if (st.screen === 'teamInfo') return this.teamInfoAction(st, key);
			if (st.screen === 'teamEdit') return this.teamEditAction(st, key);
			if (st.screen === 'home') return this.homeAction(st, key);
			if (st.screen === 'schedule') return this.scheduleAction(st, key);
			if (st.screen === 'jointPractice') return this.jointPracticeAction(st, key);
			if (st.screen === 'audition') return this.auditionAction(st, key);
			if (st.screen === 'liveSelect') return this.liveSelectAction(st, key);
			if (st.screen === 'liveConfirm') return this.liveConfirmAction(st, key);
			if (st.screen === 'liveDetail') return this.liveDetailAction(st, key);
			if (st.screen === 'result') {
				blog('結果: 次へ');
				await probe().tap('nextButton');
				return true;
			}
			if (st.screen === 'ending') return this.endingAction(st, key);
			if (st.screen === 'invite') return this.inviteAction(st, key);
			if (st.screen === 'growth') return this.growthAction(st, key);
			return false;
		}
		/** @param {ScHaloSnapshotState} st */
		async homeAction(st, key) {
			if (this.actedKey === key && S.ticks - this.homeActTick < 8) return false;
			this.homeActTick = S.ticks;
			// 休み約束: 履行対象が btnRest の週は休んで約束を履行する (wing と同じ)
			if (st.promise && st.promise.target === 'btnRest') {
				this.restPending = false;
				this.actedKey = key;
				blog('ホーム: 約束を履行 (休む)');
				await probe().tap('btnRest');
				return true;
			}
			// レッスン/お仕事約束がある週は休まない (約束を優先)
			if (this.restPending && st.promise) {
				this.restPending = false;
				blog('ホーム: 約束を優先し、休まない');
			}
			if (this.restPending) {
				this.restPending = false;
				this.actedKey = key;
				blog('ホーム: お休みする');
				await probe().tap('btnRest');
				return true;
			}
			// 全員離脱 (spec2000・S2): 目途到達後は合同練習の前にチームを1人にする。
			// 目途判定はホームでも行う (週の入口で離脱を済ませるため)
			this.checkGather(st, key);
			if (config.spec2000 && this.gatherDone && !this.released && st.season === 2) {
				const hasUnit = (lastSnap && lastSnap.buttons || []).some((b) => b && b.name === 'btnUnit');
				if (hasUnit) {
					this.releasing = true;
					this.releaseTicks = 0;
					this.actedKey = key;
					blog('ホーム: 全員離脱のためチーム情報を開く');
					await probe().tap('btnUnit');
					return true;
				}
				if (this.releaseKey !== key) {
					this.releaseKey = key;
					blog('ホーム: btnUnit が見つからず離脱できない (次週再試行)');
				}
			}
			const hasGrowth = (lastSnap && lastSnap.buttons || []).some((b) => b && b.name === 'btnGrowth');
			if (hasGrowth && this.growthKey !== key) {
				this.growthKey = key;
				blog('ホーム: 成長画面で割り振りを確認');
				await probe().tap('btnGrowth');
				return true;
			}
			this.actedKey = key;
			blog('ホーム: プロデュースへ (シーズン' + st.season + (st.live ? ' ライブ週' : ' 残り' + st.weeksLeft + '週') + ')');
			await probe().tap('produceButton');
			return true;
		}
		/**
		 * S2 の集め目安 (Wiki の3総合チャート): 「残り週数 + アドバイス総数」が
		 * 基準 (強化練習プラン: 2総合=28 / 3総合=44 / 4総合=60) に届いたら目途到達。
		 * 読めない場合は null (フェイルオープンで通常動作)
		 * @param {ScHaloSnapshotState} st
		 */
		gatherScore(st) {
			if (!st.advice || st.weeksLeft == null) return null;
			return st.weeksLeft + st.advice.reduce((a, b) => a + b, 0);
		}
		sogoThreshold() {
			return ({ 2: 28, 3: 44, 4: 60 })[config.sogoTarget] || 44;
		}
		/**
		 * 目途判定を更新し、集め継続中なら true を返す (spec2000・S2 のみ)。
		 * 集めの間は合同練習・オーディションに行かずレッスン/お仕事で集める
		 * @param {ScHaloSnapshotState} st
		 */
		checkGather(st, key) {
			if (!config.spec2000 || st.season !== 2 || this.gatherDone) return false;
			const score = this.gatherScore(st);
			if (score == null) return false;
			const total = score - st.weeksLeft;
			if (score >= this.sogoThreshold()) {
				this.gatherDone = true;
				blog('集め: 目途到達 (残り' + st.weeksLeft + '週 + アドバイス' + total + '個 = ' + score + ' ≥ ' + this.sogoThreshold() + ') → 全員離脱 → 合同・オデ解禁');
				return false;
			}
			if (this.gatherKey !== key) {
				this.gatherKey = key;
				blog('集め: 継続中 (残り' + st.weeksLeft + '週 + アドバイス' + total + '個 = ' + score + ' < ' + this.sogoThreshold() + ') → 合同・オデに行かず集める');
			}
			return true;
		}
		/** @param {ScHaloSnapshotState} st */
		async teamInfoAction(st, key) {
			if (!this.releasing) {
				// halo が開いたのではないパネルは閉じる
				const back = snapBackBtn();
				if (back) await probe().tap(back);
				return true;
			}
			if (++this.releaseTicks > 90) {
				blog('チーム情報: 離脱が進まない → 諦めて続行する');
				this.releasing = false;
				this.released = true;
				const back = snapBackBtn();
				if (back) await probe().tap(back);
				return true;
			}
			const edit = (lastSnap && lastSnap.buttons || []).find((b) => b && b.name === 'temporaryUnitEditButton');
			if (!edit || !edit.center) { blog('チーム情報: 編集ボタンが見つからない'); return false; }
			blog('チーム情報: チーム編集を開く');
			await probe().tap(edit.center);
			return true;
		}
		/** @param {ScHaloSnapshotState} st */
		async teamEditAction(st, key) {
			// 離脱確認ダイアログが出ている間は触らない (確定は tick の先行処理)
			if (texts0(lastSnap).some((t) => t.indexOf('離脱させますか') >= 0)) return false;
			if (!this.releasing) {
				const back = snapBackBtn();
				if (back) await probe().tap(back);
				return true;
			}
			if (++this.releaseTicks > 90) {
				blog('チーム編集: 離脱が進まない → 諦めて続行する');
				this.releasing = false;
				this.released = true;
				const back = snapBackBtn();
				if (back) await probe().tap(back);
				return true;
			}
			if (st.removeBtnCenters.length) {
				blog('チーム編集: メンバーを離脱させる (残り ' + st.removeBtnCenters.length + ' 人)');
				await probe().tap(st.removeBtnCenters[0]);
				return true;
			}
			this.released = true;
			this.releasing = false;
			blog('チーム編集: 全員離脱が完了 → 以後の勧誘はキャンセルする');
			const back = snapBackBtn();
			if (back) await probe().tap(back);
			return true;
		}
		/** @param {ScHaloSnapshotState} st */
		async scheduleAction(st, key) {
			if (this.actedKey === 'sch:' + key) {
				// 決定タップが空振りすると週が進まないまま固まるため、30 tick (≈21秒)
				// 経っても同じ画面・同じ週なら actedKey を解除してやり直す (sc-step と同じ対策)
				if (S.ticks - this.actTick < 30) return false;
				blog('スケジュール: 決定が反映されていない → 再試行する');
				this.actedKey = '';
			}
			if (st.troubleRate != null && st.troubleRate > config.troubleRest && !st.promise) {
				blog('スケジュール: トラブル率 ' + st.troubleRate + '% > ' + config.troubleRest + '% → 戻って休む');
				this.restPending = true;
				const back = snapBackBtn();
				if (back) await probe().tap(back);
				return true;
			}
			const gathering = this.checkGather(st, key);
			// 全員離脱が済んでいなければ、合同・オデより先にホームへ戻って離脱する
			if (config.spec2000 && this.gatherDone && !this.released && st.season === 2) {
				blog('スケジュール: 全員離脱を先に行う → ホームへ戻る');
				const back = snapBackBtn();
				if (back) await probe().tap(back);
				return true;
			}
			if (st.promise && this.promiseKey !== key) {
				this.promiseKey = key;
				blog('スケジュール: 約束の履行週 → ' + st.promise.target + ' を最優先 (合同練習・オーディション・休みより優先)');
			}
			if (st.jointAvailable && this.jointKey !== key && !st.promise && !gathering) {
				blog('スケジュール: 合同練習を確認する');
				await probe().tap(st.jointBtnCenter || { x: 115, y: 457 });
				return true;
			}
			if (st.auditionUnlocked && this.auditionKey !== key && !st.promise && !gathering) {
				blog('スケジュール: オーディションタブを確認する');
				await probe().tap({ x: 107, y: 307 });
				return true;
			}
			// 約束の履行週は対象施設を最優先する (wing と同じ)
			const promisedFac = st.promise && st.promise.screen === 'schedule'
				? st.facilities.find((f) => f.name === st.promise.target) : null;
			const fac = promisedFac || st.facilities.find((f) => f.slot === config.mode) || st.facilities.find((f) => f.name === FACILITY_NAMES[config.mode - 1]);
			if (!fac) { blog('スケジュール: 施設が読めない'); return false; }
			if (st.selectedSlot === fac.slot) {
				this.actedKey = 'sch:' + key;
				this.actTick = S.ticks;
				blog('スケジュール: ' + fac.name + ' (Lv.' + fac.lv + ') を決定');
				await probe().tap('decisionButton');
				await sleepMs(2000); // 実行後の画面遷移 (招待が入る場合もある) を待つ
				return true;
			}
			blog('スケジュール: ' + fac.name + ' を選択');
			await probe().tap(fac.center);
			return true;
		}
		/** @param {ScHaloSnapshotState} st */
		async jointPracticeAction(st, key) {
			// パネルを開いた週は、閉じた後にスケジュール側で再入しない
			this.jointKey = key;
			if (config.spec2000) {
				// 目標B: 総合能力強化練習 (+300) > 特化の効率相談 (+300・上限+100) > 特化の強化練習。
				// 総合は消費アドバイスが大きい (各3×5種) ため、効率 100% の週だけ撃つ
				// (71-99% では効果が 70% に落ちる。効率が読めない場合は従来どおり撃つ)
				const eff = st.jointEfficiency;
				const sogoOk = eff == null || eff >= 100;
				const pick =
					(sogoOk ? st.jointCards.find((c) => c.name === '総合能力強化練習' && !c.shortage) : null) ||
					st.jointCards.find((c) => c.genre === config.mode && c.name && c.name.indexOf('効率相談') >= 0 && !c.shortage) ||
					st.jointCards.find((c) => c.genre === config.mode && !c.shortage);
				if (!sogoOk && !pick && st.jointCards.some((c) => c.name === '総合能力強化練習' && !c.shortage)) {
					blog('合同練習[2000]: 総合は効率 ' + eff + '% のため見送る (100% の週に撃つ) → 閉じる');
					await probe().tap({ x: 117, y: 159 });
					return true;
				}
				if (!pick) {
					blog('合同練習[2000]: 実行できるカードがない → 閉じる');
					await probe().tap({ x: 117, y: 159 });
					return true;
				}
				if (!pick.isCenter) {
					blog('合同練習[2000]: ' + (pick.name || '特化カード') + ' を中央へ');
					await probe().tap(pick.center);
					return true;
				}
				if (this.actedKey === 'joint:' + key) {
					if (S.ticks - this.actTick < 30) return false;
					blog('合同練習[2000]: 決定が反映されていない → 再試行する');
					this.actedKey = '';
				}
				this.actedKey = 'joint:' + key;
				this.actTick = S.ticks;
				blog('合同練習[2000]: ' + (pick.name || '特化の強化練習') + ' を実行');
				await probe().tap('decisionButton');
				await sleepMs(2000);
				return true;
			}
			const spec = st.jointCards.find((c) => c.genre === config.mode);
			if (!spec) {
				blog('合同練習: 特化の強化練習が提示されていない → 閉じる');
				await probe().tap({ x: 117, y: 159 });
				return true;
			}
			if (spec.shortage) {
				blog('合同練習: 特化の強化練習はアドバイス不足 → 閉じる');
				await probe().tap({ x: 117, y: 159 });
				return true;
			}
			if (!spec.isCenter) {
				blog('合同練習: 特化カード (' + (spec.name || '') + ') を中央へ');
				await probe().tap(spec.center);
				return true;
			}
			if (this.actedKey === 'joint:' + key) {
				if (S.ticks - this.actTick < 30) return false;
				blog('合同練習: 決定が反映されていない → 再試行する');
				this.actedKey = '';
			}
			this.actedKey = 'joint:' + key;
			this.actTick = S.ticks;
			blog('合同練習: ' + (spec.name || '特化の強化練習') + ' を実行');
			await probe().tap('decisionButton');
			await sleepMs(2000);
			return true;
		}
		/** @param {ScHaloSnapshotState} st */
		async auditionAction(st, key) {
			// この週のオーディション確認は 1 回だけ (戻った後に再入しない)
			this.auditionKey = key;
			if (this.actedKey === 'sch:' + key) {
				if (S.ticks - this.actTick < 30) return false;
				blog('オーディション: 決定が反映されていない → 再試行する');
				this.actedKey = '';
			}
			// 一覧で選択済みなら、パネルが閉じたのを確認して決定する
			if (this.audPicked === key) {
				if (st.auditionList) {
					if (S.ticks - this.audPickTick > 15) {
						blog('オーディション: 選択が反映されていない → 一覧で選び直す');
						this.audPicked = '';
					} else return false; // パネルが閉じるのを待つ
				} else {
					this.audPicked = '';
					this.actedKey = 'sch:' + key;
					this.actTick = S.ticks;
					blog('オーディション: 一覧で選択した候補 → 決定');
					await probe().tap('decisionButton');
					await sleepMs(2000);
					return true;
				}
			}
			if (!st.auditionList) {
				if (this.audListDone === key) {
					// 一覧で条件を満たす候補がなかった週はレッスンへ戻る
					blog('オーディション: 成功率' + config.auditionMinRate + '%以上の候補なし → レッスンへ戻る');
					await probe().tap({ x: 117, y: 159 });
					return true;
				}
				if (this.audListKey !== key) {
					// 中央カードを押してオーディション一覧を開く
					this.audListKey = key;
					blog('オーディション: 中央カードを押して一覧を開く');
					const a = st.audition;
					await probe().tap(a && a.center ? a.center : { x: 682, y: 301 });
					return true;
				}
				return false; // 一覧が開くのを待つ
			}
			if (this.audListDone === key) return false; // パネルを閉じている途中
			if (this.audScrollKey !== key) { this.audScrollKey = key; this.audScrollCount = 0; this.audScrollTick = -99; }
			// 一覧から選ぶ: 成功率が基準以上の中で、特化ジャンルの pt が最大の候補
			const specIdx = config.mode - 1;
			const cands = st.auditionList.filter((r) => r.successRate != null && r.successRate >= config.auditionMinRate && r.pts[specIdx] != null);
			const closeBtn = () => (lastSnap && lastSnap.buttons || []).find((b) => b && b.texture && b.texture.indexOf('close_icon_button_blue.png') >= 0 && b.center);
			if (!cands.length) {
				this.audListDone = key;
				blog('オーディション: 一覧に成功率' + config.auditionMinRate + '%以上の候補がない → 閉じてレッスンへ');
				const close = closeBtn();
				await probe().tap(close ? close.center : { x: 1027, y: 43 });
				return true;
			}
			cands.sort((a, b) => (b.pts[specIdx] - a.pts[specIdx]) || ((b.successRate || 0) - (a.successRate || 0)) || ((b.fans || 0) - (a.fans || 0)));
			const best = cands[0];
			// 対象行は画面中央 (y=320) まで寄せてから選ぶ: 画面内でも一覧の枠の
			// 上下端で見切れている行は、ボタンが読めてもタップが効かないため。
			// 上限まで寄せきれなければ、下の表示中候補への切替に委ねる
			const CENTER_Y = 320;
			const bestY = best.selectImgCenter ? best.selectImgCenter.y : null;
			if (bestY != null && Math.abs(bestY - CENTER_Y) > 60 && probe().swipe && this.audScrollCount < 12) {
				if (S.ticks - this.audScrollTick < 3) return false;
				this.audScrollTick = S.ticks;
				this.audScrollCount++;
				const dy = Math.max(-280, Math.min(280, Math.round(bestY - CENTER_Y)));
				blog('オーディション: 対象行を中央へ寄せる (y=' + Math.round(bestY) + ' → ' + CENTER_Y + ', ' + this.audScrollCount + '回目)');
				await probe().swipe({ x: 700, y: CENTER_Y }, { x: 700, y: CENTER_Y - dy }, { durationMs: 350 });
				return true;
			}
			if (best.selectCenter) {
				this.audPicked = key;
				this.audPickTick = S.ticks;
				blog('オーディション: 一覧から選択 (成功率' + best.successRate + '% / ' + GENRE_JA[config.mode] + 'pt ' + best.pts[specIdx] + ' / ファン +' + best.fans + ')');
				await probe().tap(best.selectCenter);
				return true;
			}
			const visible = cands.find((r) => r.selectCenter);
			if (visible) {
				this.audPicked = key;
				this.audPickTick = S.ticks;
				blog('オーディション: 対象行を寄せきれないため表示中の最良候補を選択 (成功率' + visible.successRate + '% / ' + GENRE_JA[config.mode] + 'pt ' + visible.pts[specIdx] + ')');
				await probe().tap(visible.selectCenter);
				return true;
			}
			this.audListDone = key;
			blog('オーディション: 選択できる候補が表示範囲にない → 閉じてレッスンへ');
			const close = closeBtn();
			await probe().tap(close ? close.center : { x: 1027, y: 43 });
			return true;
		}
		/** @param {ScHaloSnapshotState} st */
		async liveSelectAction(st, key) {
			const row = st.liveRows.find((r) => r.genre === config.mode) || st.liveRows[0];
			if (!row) { blog('ライブ: 候補が読めない'); return false; }
			if (this.actedKey === 'live:' + key) {
				if (S.ticks - this.actTick < 30) return false;
				blog('ライブ: 挑戦が反映されていない → 最初からやり直す');
				this.actedKey = '';
				this.liveStageKey = '';
			}
			if (this.liveStageKey !== key) {
				// 行タップ直後は choice frame が出ないことがあるため、
				// タップ → 数 tick 待つ → challenge の順にする (手動ランで検証済みの手順)
				this.liveStageKey = key;
				this.liveTapTick = S.ticks;
				blog('ライブ: 特化 (' + GENRE_JA[config.mode] + ') の行を選択');
				await probe().tap(row.center);
				return true;
			}
			if (S.ticks - this.liveTapTick < 2) return false;
			this.actedKey = 'live:' + key;
			this.actTick = S.ticks;
			blog('ライブ: 挑戦する');
			await probe().tap(st.challengeCenter || { x: 657, y: 567 });
			await sleepMs(2000);
			return true;
		}
		/** @param {ScHaloSnapshotState} st */
		async liveConfirmAction(st, key) {
			if (this.actedKey === 'live:' + key) {
				if (S.ticks - this.actTick < 30) return false;
				blog('ライブ: 挑戦確認が反映されていない → 押し直す');
				this.actedKey = '';
			}
			this.actedKey = 'live:' + key;
			this.actTick = S.ticks;
			blog('ライブ: 挑戦確認ポップアップ → 挑戦する');
			await probe().tap(st.challengeCenter || { x: 657, y: 566 });
			await sleepMs(2000);
			return true;
		}
		/** @param {ScHaloSnapshotState} st */
		async liveDetailAction(st, key) {
			if (this.actedKey === 'livedetail:' + key) {
				if (S.ticks - this.actTick < 30) return false;
				blog('ライブ: 詳細ポップアップが閉じない → 押し直す');
				this.actedKey = '';
			}
			this.actedKey = 'livedetail:' + key;
			this.actTick = S.ticks;
			blog('ライブ: 詳細ポップアップを閉じる');
			await probe().tap(st.cancelCenter || { x: 568, y: 566 });
			return true;
		}
		/** @param {ScHaloSnapshotState} st */
		async endingAction(st, key) {
			const names = new Set((lastSnap && lastSnap.buttons || []).map((b) => b && b.name));
			if (names.has('btnDecide')) {
				blog('終了: フェスアイドル誕生画面を確定へ');
				await probe().tap('btnDecide');
				return true;
			}
			if (names.has('btnNext')) {
				blog('終了: 評価画面を進める');
				await probe().tap('btnNext');
				return true;
			}
			return false;
		}
		/** @param {ScHaloSnapshotState} st */
		async inviteAction(st, key) {
			const buttons = (lastSnap && lastSnap.buttons) || [];
			const hasBtn = (name) => buttons.some((b) => b && b.name === name);
			// 初回のチュートリアルページャが重なっていたら先に閉じる
			if (hasBtn('forwardButton') && hasBtn('closeButton')) {
				blog('招待: チュートリアルを閉じる');
				await probe().tap('closeButton');
				return true;
			}
			const advText = texts0(lastSnap).find((t) => t.indexOf('が獲得可能') >= 0) || '';
			const nameText = texts0(lastSnap).find((t) => t.indexOf('（') >= 0) || '';
			const judge = () => {
				// 全員離脱後は勧誘をすべてキャンセルする (離脱したアイドルは再勧誘もできない)
				if (this.released) return { recruit: false, why: '全員離脱済み', cancel: true };
				if (config.spec2000) {
					// 目標B: アドバイス収入が生命線。ジャンル系アドバイスを持つ候補と
					// 総合向きの5人は勧誘し、それ以外は見送る
					const sogo = SOGO_FAMILY.some((n) => nameText.indexOf(n) >= 0);
					return { recruit: /(ボーカル|ダンス|ビジュアル)アドバイス/.test(advText) || sogo, why: sogo ? '総合向き' : 'ジャンル系アドバイス' };
				}
				return { recruit: advText.indexOf(ADVICE_JA[config.mode]) >= 0, why: '特化アドバイス' };
			};
			const cands = st.inviteCandidates || [];
			if (!cands.length) {
				// 候補一覧が読めない画面では従来どおり表示中の候補を直接判断する。
				// 既に操作済みなら確認ダイアログか画面遷移を待つ (毎 tick 押し直すと
				// 確定で閉じた直後にダイアログを開き直す。2026-11-24 実機で確認)
				if (this.inviteKey === key) {
					if (S.ticks - this.inviteTick < 30) return true;
					blog('招待: 操作が反映されていない → やり直す');
					this.inviteKey = '';
				}
				this.inviteKey = key;
				this.inviteTick = S.ticks;
				const j = judge();
				if (j.recruit) {
					blog('招待: 勧誘する (' + j.why + ')');
					await probe().tap('inviteToTeamButton');
				} else {
					blog('招待: 見送り (' + (j.cancel ? '勧誘キャンセル: ' + j.why : j.why + 'なし') + ')');
					await probe().tap('closeProduceInvitationButton');
				}
				return true;
			}
			// 候補を 1 人ずつ処理する: 未処理かつ未勧誘の候補を選び、判断し、
			// 勧誘する場合は確認ダイアログ (tick の先行処理) に確定させる。
			// 勧誘済みの候補はボタンが無反応になるため最初から除外する
			// (2026-11-24 実機: 加入済みの真乃が毎週提示され続け、押しても開かなかった)
			const next = cands.find((c) => !c.invited && !this.inviteDone.has(c.chara));
			if (!next) {
				if (this.inviteKey === 'close:' + key) {
					if (S.ticks - this.inviteTick < 30) return true;
					this.inviteKey = '';
				}
				this.inviteKey = 'close:' + key;
				this.inviteTick = S.ticks;
				blog('招待: 候補をすべて処理した → 終了する');
				await probe().tap('closeProduceInvitationButton');
				return true;
			}
			if (!next.selected) {
				// 候補列は横スクロールで、左端 (x≈330) に来た候補はタップが
				// ボタンに届かない (2026-11-25 実機検証: x≤350 は無反応、
				// x=412 は可。ラン2で めぐる が2週連続で取りこぼされた原因)。
				// タップ可能域 [430, 1000] の外にいる候補は、先にスワイプで
				// 域内へ寄せてからタップする
				if ((next.center.x < 430 || next.center.x > 1000) && probe().swipe) {
					const skey = key + ':' + next.chara;
					if (this.inviteScrollKey !== skey) { this.inviteScrollKey = skey; this.inviteScrollCount = 0; }
					if (this.inviteScrollCount < 4) {
						if (S.ticks - this.inviteScrollTick < 5) return true; // スワイプの着地待ち
						this.inviteScrollTick = S.ticks;
						this.inviteScrollCount++;
						const targetX = next.center.x < 430 ? 520 : 880;
						blog('招待: 候補 (キャラ ' + next.chara + ') をスワイプで移動 (x=' + Math.round(next.center.x) + ' → 目標 ' + targetX + ')');
						await probe().swipe({ x: 700, y: 541 }, { x: 700 + (targetX - next.center.x), y: 541 }, { durationMs: 350 });
						return true;
					}
				}
				if (this.inviteKey === 'sel:' + key + ':' + next.chara) {
					if (S.ticks - this.inviteTick === 15) {
						// 画面遷移直後はタップが飲まれることがある (実機: 灯織を取りこぼした)
						blog('招待: 候補 (キャラ ' + next.chara + ') の選択を再タップ');
						await probe().tap(next.center);
						return true;
					}
					if (S.ticks - this.inviteTick < 30) return true;
					blog('招待: 候補 (キャラ ' + next.chara + ') を選べない → 次の候補へ');
					this.inviteDone.add(next.chara);
					this.inviteKey = '';
					return true;
				}
				this.inviteKey = 'sel:' + key + ':' + next.chara;
				this.inviteTick = S.ticks;
				blog('招待: 候補 (キャラ ' + next.chara + ') を選択');
				await probe().tap(next.center);
				return true;
			}
			const j = judge();
			this.inviteDone.add(next.chara);
			if (j.recruit) {
				blog('招待: ' + (nameText || ('キャラ ' + next.chara)) + ' を勧誘する (' + j.why + ')');
				await probe().tap('inviteToTeamButton');
			} else {
				blog('招待: ' + (nameText || ('キャラ ' + next.chara)) + ' は見送り (' + (j.cancel ? '勧誘キャンセル: ' + j.why : j.why + 'なし') + ')');
			}
			return true;
		}
		/** @param {ScHaloSnapshotState} st */
		async growthAction(st, key) {
			const g = st.growth;
			const back = snapBackBtn();
			if (!g || !g.rows.length) { if (back) await probe().tap(back); return true; }
			// 自分で割り振り (ステージング) したら「習得する」で確認ダイアログを開く
			if (this.staged) {
				const acq = snapButtons().find((b) => b && b.texture && b.texture.startsWith('acquire_button'));
				if (acq && acq.center && this.acquireTries < 3) {
					this.acquireTries++;
					blog('成長: 習得する (確認ダイアログへ)');
					await probe().tap(acq.center);
					return true;
				}
				// 確認ダイアログが開かないままなら割り振りは無かったものとして戻る
				this.staged = false;
				this.acquireTries = 0;
				if (back) await probe().tap(back);
				return true;
			}
			const affordable = (row) => {
				if (!row || !g.pts) return false;
				return row.costs.every((c, i) => c == null || (g.pts[i] != null && g.pts[i] >= c));
			};
			// ロックステップ割り振り (sc-step と同方式、halo/step 共通、値・上限に
			// 制限なし): 優先順は 特化 → 他ジャンル → メンタル。値 < 上限なら
			// ステータス行を max、値 >= 上限なら上限行とステータス行を交互に
			// plus し、pt が続く限り上げる (上限行の max は pt を浪費するため
			// 使わない)。メンタルも他属性と同様に扱う。ただし現在値が基準値
			// (valueTargets: 特化 1000 / 他 700 / メンタル 500、モード共通) 以上
			// では、その属性の pt 残量が reservePt 未満になったら強化をやめる
			const specAttr = PT_TYPES[config.mode - 1];
			const order = [specAttr].concat(PT_TYPES.slice(0, 3).filter((a2) => a2 !== specAttr)).concat(['mental']);
			const tag = config.spec2000 ? '成長[2000]' : '成長';
			for (const attr of order) {
				const baseVal = attr === specAttr ? config.valueTargets.spec : (attr === 'mental' ? config.valueTargets.mental : config.valueTargets.other);
				const val = g.stats ? g.stats[attr] : null;
				const cap = g.caps ? g.caps[attr] : null;
				if (val == null || cap == null) continue;
				const ptIdx = PT_TYPES.indexOf(attr);
				const bal = g.pts ? g.pts[ptIdx] : null;
				if (val >= baseVal && bal != null && bal < config.reservePt) continue; // 基準値到達後は pt を温存
				const statRow = g.rows.find((r) => r.attr === attr && !r.cap);
				const capRow = g.rows.find((r) => r.attr === attr && r.cap);
				if (val < cap && statRow && statRow.maxCenter && affordable(statRow)) {
					blog(tag + ': ' + statRow.label + ' を最大まで割り振る (' + val + '/' + cap + ')');
					await probe().tap(statRow.maxCenter);
					this.staged = true;
					return true;
				}
				if (val >= cap && capRow && capRow.plusCenter && affordable(capRow)) {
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
					blog(tag + ': ' + capRow.label + ' / ' + (statRow ? statRow.label : '?') + ' を交互に (' + val + '/' + cap + ' → ' + v + '/' + cp + ')');
					this.staged = true;
					return true;
				}
			}
			blog(tag + ': 割り振れる pt がない → 戻る');
			if (back) await probe().tap(back);
			return true;
		}
	}

	/** @type {Halo} */
	const halo = new Halo();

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
					await halo.tick(snap);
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
			hluiTab = h.Tab('sc-halo');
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
		const st = halo.state;
		const last = S.log.length ? S.log[S.log.length - 1].msg : '';
		const lines = [
			{ text: 'sc-halo', tag: 'h2' },
			{ text: '状態: ' + (S.running ? '実行中' : '停止') + ' / ticks ' + S.ticks + (S.stopReason ? ' / ' + S.stopReason : ''), tag: 'p', id: 'halo-status' },
		];
		if (st && st.season != null) lines.push({ text: 'シーズン' + st.season + (st.camp ? ' (合宿)' : '') + (st.live ? ' (ライブ)' : '') + ' / 残り' + st.weeksLeft + '週 / ファン ' + st.fans, tag: 'p', id: 'halo-produce' });
		if (st) lines.push({ text: '画面: ' + (st.screen || '-') + ' / トラブル率 ' + (st.troubleRate != null ? st.troubleRate + '%' : '-') + ' / アドバイス ' + (st.advice ? '[' + st.advice.join(',') + ']' : '-'), tag: 'p', id: 'halo-params' });
		lines.push({ text: '最新ログ: ' + last, tag: 'p', id: 'halo-log' });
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
			if (typeof opts.spec2000 === 'boolean') config.spec2000 = opts.spec2000;
			if (typeof opts.sogoTarget === 'number') config.sogoTarget = opts.sogoTarget;
		}
		if (S.running) return status();
		S.running = true;
		S.startedAt = now();
		S.ticks = 0;
		S.stopReason = '';
		halo.actedKey = '';
		halo.actTick = -99;
		halo.gatherDone = false;
		halo.gatherKey = '';
		halo.released = false;
		halo.releasing = false;
		halo.audListKey = '';
		halo.audListDone = '';
		halo.audPicked = '';
		halo.audScrollKey = '';
		halo.audScrollCount = 0;
		hluiInit();
		blog('sc-halo 開始 (mode=' + config.mode + (config.spec2000 ? ', spec2000' : '') + ')');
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
		blog('sc-halo 停止: ' + S.stopReason);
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
			haloState: halo.state,
			log: S.log.slice(),
		};
	}

	// ------------------------------------------------------------ バッジ

	const BADGE_ID = 'sc-halo-badge';
	function renderBadge() {
		try {
			const doc = window.document;
			if (!doc || !doc.body) return;
			let el = doc.getElementById(BADGE_ID);
			if (!el) {
				el = doc.createElement('div');
				el.id = BADGE_ID;
				el.style.cssText = 'position:fixed;left:8px;bottom:145px;z-index:99999;background:rgba(20,20,30,.82);color:#fff;font:12px/1.5 sans-serif;padding:4px 8px;border-radius:6px;cursor:pointer;';
				el.addEventListener('click', () => { if (S.running) stop('バッジ'); });
				doc.body.appendChild(el);
			}
			el.textContent = '🌟 scHalo ' + (S.running ? '実行中 ticks=' + S.ticks + ' (クリックで停止)' : '停止中');
		} catch (e) { /* noop */ }
	}
	window.document.addEventListener('keydown', (ev) => {
		if (ev.key === 'Escape' && S.running) { stop('Esc'); return; }
		if (ev.altKey && ev.shiftKey && (ev.key === 'H' || ev.key === 'h')) {
			if (S.running) stop('Alt+Shift+H'); else start();
		}
	});
	renderBadge();

	window.__scHalo = {
		version: VERSION,
		config,
		start,
		stop,
		status,
		haloState: (snap) => haloState(snap || snapNow()),
		halo,
	};
	if (window.__scProbe) window.__scProbe.__scHalo = window.__scHalo;
})();
