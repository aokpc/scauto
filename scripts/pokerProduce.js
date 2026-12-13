/// <reference path="../sc-probe.d.ts" />
/// <reference path="../sc-tools.d.ts" />
// 283ステージ (/283StageProduce) のプロデュース自動進行。
// 前提: プロデュース進行中の画面 (週の行動選択 / レッスン / ステージ /
// 自主練 / 自由行動のいずれか) から開始する。どの画面からでも再開でき、
// プロデュース終了 (ホームへ戻る等) か上限到達で戻る。
//
// 画面判定はボタン名とテキストで行う:
//   - ポーカー画面: openButton + 手札候補 (tex:10001xxx_NN.png)
//   - 自主練ショップ: leaveShopButton / 入口: goToShopButton
//   - レッスン入口: pokerLessonStartButton / ステージ入口: pokerLiveStartButton
//   - 自由行動: freeTimeActButton + addCardButton 等
//   - 結果画面: 「結果」テキスト
// ポーカーの確定/変更は、手札の全部分集合を役判定し、所持心得と
// リーダースキル (ツーペア テクニック+9 前提) の効果込みで推定スコア
// 最大の組み合わせを選ぶ。目標ペースに届かず変更が残っていれば、
// 役に使わないカードを交換する。
// scAuto 実行下でも動くよう、ページ遷移はタップのみ (location.href を
// 使わない)、毎回スナップショットを読み直してからタップし、__scAuto の
// 状態には触れない。
/**
 * @param {ScToolContext} ctx
 * @returns {Promise<ScPokerProduceResult>}
 */
async function pokerProduce(ctx) {
	const args = (ctx && ctx.args) || {};
	const log = (ctx && ctx.log) || function (m) { console.log('[sc-tools] ' + m); };
	const state = {};
	const result = { weeks: 0, lessons: 0, stages: 0, shops: 0, freeActions: 0, bought: [], stopped: undefined, error: undefined };
	const mode = args.mode || 1; // 1 vocal / 2 dance / 3 visual
	const maxMinutes = args.maxMinutes || 180;
	const deadline = Date.now() + maxMinutes * 60000;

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
	function textAt(s, x, y, tol) {
		const t = (s.texts || []).find(function (t) {
			return t.center && Math.abs(t.center.x - x) <= (tol || 30) && Math.abs(t.center.y - y) <= 16;
		});
		return t ? t.text : null;
	}
	function numText(s, x, y, tol) {
		const t = textAt(s, x, y, tol);
		if (t == null) return null;
		const m = /[0-9][0-9,]*/.exec(String(t));
		const n = m ? parseInt(m[0].replace(/,/g, ''), 10) : NaN;
		return isNaN(n) ? null : n;
	}
	async function tapPt(p, seq) {
		if (!p) return false;
		await __scProbe.tap({ x: Math.round(p.x), y: Math.round(p.y) }, seq ? { seq: seq, wait: 100 } : undefined);
		return true;
	}
	async function tapBtn(b, seq) { return b && b.center ? tapPt(b.center, seq) : false; }
	// 画面が変わるまで seq を変えてリトライするタップ
	async function tapUntil(b, changed, tries) {
		const seqs = [undefined, 'touch', 'mouse', 'pointer'];
		for (let i = 0; i < (tries || 6); i++) {
			const s = snap();
			if (s && changed(s)) return true;
			const cur = b && b.name ? btn(s, b.name) : b;
			await tapBtn(cur || b, seqs[i % seqs.length]);
			await sleepMs(2500);
		}
		const s = snap();
		return !!(s && changed(s));
	}

	// ---- ポーカー評価 ----
	// 役テーブル: [名前, テクニック基礎, センス基礎]
	const HANDS = {
		high: [10, 1], pair: [20, 2], twoPair: [40, 2], three: [60, 3],
		straight: [70, 4], flush: [80, 4], fullHouse: [90, 4], four: [150, 7],
		straightFlush: [200, 10], sixStraight: [200, 10], five: [250, 12],
		flushHouse: [300, 14], flushFive: [350, 16],
	};
	const HAND_ORDER = ['flushFive', 'flushHouse', 'five', 'sixStraight', 'straightFlush',
		'four', 'fullHouse', 'flush', 'straight', 'three', 'twoPair', 'pair', 'high'];
	function rankPoint(r) { return r === 1 ? 11 : Math.min(r, 10); }
	// cards: [{rank, subRank, suit, almighty, multiplier, sensePlus, techPlus}]
	// 戻り値 {hand, tech, sense, score} (心得・リーダー込み推定)
	function evaluate(cards, kokoroe, ctx2) {
		if (!cards.length) return null;
		// ダブルカードのランク選択肢を展開 (最大 2^枚数、実用上少数)
		let variants = [[]];
		for (const c of cards) {
			const ranks = c.subRank && c.subRank !== c.rank ? [c.rank, c.subRank] : [c.rank];
			const next = [];
			for (const v of variants) for (const r of ranks) next.push(v.concat([Object.assign({}, c, { rank: r })]));
			variants = next.slice(0, 64);
		}
		let best = null;
		for (const cs of variants) {
			const ev = evaluateFixed(cs, kokoroe, ctx2);
			if (ev && (!best || HAND_ORDER.indexOf(ev.hand) < HAND_ORDER.indexOf(best.hand))) best = ev;
		}
		return best;
	}
	function evaluateFixed(cs, kokoroe, ctx2) {
		const n = cs.length;
		const counts = {};
		for (const c of cs) counts[c.rank] = (counts[c.rank] || 0) + 1;
		const groups = Object.values(counts).sort(function (a, b) { return b - a; });
		const suits = new Set(cs.filter(function (c) { return !c.almighty; }).map(function (c) { return c.suit; }));
		const isFlush = n >= 5 && suits.size <= 1 && cs.every(function (c) { return c.almighty || c.suit; });
		const ranks = Array.from(new Set(cs.map(function (c) { return c.rank; }))).sort(function (a, b) { return a - b; });
		let straightLen = 0;
		if (ranks.length === n) {
			if (ranks[n - 1] - ranks[0] === n - 1) straightLen = n;
			else if (ranks[0] === 1 && ranks.slice(1).every(function (r, i) { return r === 10 + i; }) && n === 5) straightLen = 5;
		}
		let hand = 'high';
		if (groups[0] >= 5 && isFlush) hand = 'flushFive';
		else if (groups[0] === 3 && groups[1] >= 2 && isFlush) hand = 'flushHouse';
		else if (groups[0] >= 5) hand = 'five';
		else if (straightLen >= 6) hand = 'sixStraight';
		else if (straightLen >= 5 && isFlush) hand = 'straightFlush';
		else if (groups[0] === 4) hand = 'four';
		else if (groups[0] === 3 && groups[1] >= 2) hand = 'fullHouse';
		else if (isFlush) hand = 'flush';
		else if (straightLen >= 5) hand = 'straight';
		else if (groups[0] === 3) hand = 'three';
		else if (groups[0] === 2 && groups[1] === 2) hand = 'twoPair';
		else if (groups[0] === 2) hand = 'pair';
		// スコア対象カード: 役を構成するカードのみ (簡略化: 役のランク群に属するもの)
		let scoring = cs;
		if (hand === 'pair' || hand === 'twoPair' || hand === 'three' || hand === 'four' || hand === 'five') {
			const need = hand === 'pair' ? 2 : hand === 'three' ? 3 : hand === 'four' ? 4 : hand === 'five' ? 5 : 2;
			const okRanks = Object.keys(counts).filter(function (r) {
				return hand === 'twoPair' ? counts[r] >= 2 : counts[r] >= need;
			}).map(Number);
			scoring = cs.filter(function (c) { return okRanks.indexOf(c.rank) >= 0; });
		} else if (hand === 'fullHouse' || hand === 'flushHouse') {
			const okRanks = Object.keys(counts).filter(function (r) { return counts[r] >= 2; }).map(Number);
			scoring = cs.filter(function (c) { return okRanks.indexOf(c.rank) >= 0; });
		} else if (hand === 'high') {
			scoring = [cs.slice().sort(function (a, b) { return rankPoint(b.rank) - rankPoint(a.rank); })[0]];
		}
		let tech = HANDS[hand][0];
		let sense = HANDS[hand][1];
		for (const c of scoring) {
			tech += rankPoint(c.rank);
			if (c.subRank && c.subRank !== c.rank) tech += rankPoint(c.subRank);
			if (c.techPlus) tech += c.techPlus;
			if (c.sensePlus) sense += c.sensePlus;
		}
		const containsPair = groups[0] >= 2;
		const containsTwoPair = groups[0] >= 2 && groups[1] >= 2;
		for (const k of kokoroe) {
			if (k === '響き合う星々' && containsPair) sense += 6;
			else if (k === '二重のアンサンブル' && containsTwoPair) tech += 80;
			else if (k === 'ブレないテクニック') tech += 60;
			else if (k === '好奇心旺盛' && ctx2 && ctx2.changesLeft >= 1) sense += 10;
			else if (k === 'ファーストテイク' && ctx2 && ctx2.changesLeft <= 0) sense += 10;
			else if (k === '三重奏のシンクロ' && groups[0] >= 3) tech += 150;
			else if (k === '交錯するファンサービス' && groups[0] === 2 && groups[1] === 2) sense += 8;
			else if (k === 'ミニマリスト' && ctx2 && ctx2.confirmsLeft <= 2) sense += 10;
			else if (k === '輝きはシャイニー') {
				for (const c of scoring) if (c.rank === 4 || c.rank === 1 || c.rank === 2) { sense += 4; tech += 12; }
			}
			else if (k === 'フィルムに焼き付く一瞬') { /* 全カード対象化は簡略化で無視 */ }
		}
		if (hand === 'twoPair') tech += 9; // リーダースキル前提
		for (const c of scoring) if (c.multiplier) sense = Math.floor(sense * c.multiplier);
		if (tech > 999) tech = 999;
		return { hand: hand, tech: tech, sense: sense, score: tech * sense, scoringCount: scoring.length };
	}
	// 手札候補を読み取る。スート/効果は近傍の画像から拾う
	function readHand(s) {
		const cards = [];
		for (const b of s.candidates || []) {
			const m = /^tex:(\d+)_(\d\d)\.png$/.exec(b.id || '');
			if (!m || !b.center || b.center.y < 380 || b.center.y > 560) continue;
			// スートはカード ID 末尾で決まる (02→4, 03→1, 04→2, 05→3。実機確認)
			const suitById = { '02': 4, '03': 1, '04': 2, '05': 3 };
			const card = {
				btn: b, id: m[1], rank: parseInt(m[2], 10),
				suit: suitById[m[1].slice(-2)] || 0, selected: b.center.y < 440,
			};
			for (const img of s.images || []) {
				if (!img.center || Math.abs(img.center.x - b.center.x) > 45) continue;
				const sub = /sub_rank_suit\d_(\d\d)/.exec(img.file || '');
				if (sub) card.subRank = parseInt(sub[1], 10);
				if ((img.file || '').indexOf('card_effect_label_almighty') >= 0) card.almighty = true;
				if ((img.file || '').indexOf('card_effect_label_add_multiplier') >= 0) card.multiplier = 1.4;
				if ((img.file || '').indexOf('card_effect_label_double_card') >= 0 && !card.subRank) card.double = true;
			}
			cards.push(card);
		}
		return cards.sort(function (a, b) { return a.btn.center.x - b.btn.center.x; });
	}
	function readKokoroe(s) {
		return (s.candidates || []).map(function (c) { return c.name; }).filter(Boolean);
	}
	// 確定/変更カウンタ: openButton/changeButton 近傍の数字
	function counterNear(s, b) {
		if (!b) return null;
		const t = (s.texts || []).filter(function (t) {
			return t.center && /^\d+$/.test((t.text || '').trim()) &&
				Math.abs(t.center.x - (b.center.x + 55)) < 40 && Math.abs(t.center.y - b.center.y) < 25;
		})[0];
		return t ? parseInt(t.text, 10) : null;
	}

	// ---- ポーカー 1 ターン ----
	async function playTurn(s) {
		const kokoroe = readKokoroe(s);
		let hand = readHand(s);
		if (!hand.length) return false;
		// ドローアニメーション中は手札が欠ける。安定するまで待つ
		if (hand.length < 8) {
			await sleepMs(2500);
			const s2 = snap();
			const hand2 = s2 ? readHand(s2) : [];
			if (hand2.length > hand.length) { s = s2; hand = hand2; }
		}
		const openB = btn(s, 'openButton');
		const changeB = btn(s, 'changeButton');
		const confirmsLeft = counterNear(s, openB);
		const changesLeft = counterNear(s, changeB);
		// 全部分集合で最良の確定組み合わせを探す
		// 「[ツーペア]しか得点されません」等の役限定ステージ対応
		const handOnly = (function () {
			const map = { 'ハイカード': 'high', 'ワンペア': 'pair', 'ツーペア': 'twoPair', 'スリーカード': 'three', 'ストレート': 'straight', 'フラッシュ': 'flush', 'フルハウス': 'fullHouse', 'フォーカード': 'four' };
			for (const t of s.texts) {
				const m = t.text.match(/\[(.+?)\]しか得点/);
				if (m && map[m[1]]) return map[m[1]];
			}
			return null;
		})();
		const rankCap = s.texts.some(function (t) { return t.text.trim() === '/30'; }) ? 30 : null;
		let best = null;
		const n = hand.length;
		for (let mask = 1; mask < (1 << n); mask++) {
			const sub = hand.filter(function (_, i) { return mask & (1 << i); });
			const ev = evaluate(sub, kokoroe, { changesLeft: changesLeft, confirmsLeft: confirmsLeft });
			if (!ev) continue;
			if (handOnly && ev.hand !== handOnly) continue;
			if (rankCap != null && sub.reduce(function (a, c) { return a + c.rank; }, 0) > rankCap) continue;
			if (!best || ev.score > best.ev.score) best = { sub: sub, ev: ev };
		}
		if (!best) {
			// 限定役が作れない: 変更で引き直すため最弱を仮置き
			best = { sub: hand.slice(0, 1), ev: { hand: 'high', score: 0 } };
		}
		// 目標ペース: 累計と目標が読めれば使う。読めなければ固定閾値
		const goal = numText(s, 1079, 200, 60);
		const pace = s.texts.some(function (t) { return t.text === 'ステージ'; }) ? 2000 : 400;
		const wantChange = changesLeft > 0 && best.ev.score < pace &&
			(best.ev.hand === 'high' || best.ev.hand === 'pair' || best.ev.hand === 'twoPair');
		log('pokerProduce: 手札' + hand.map(function (c) { return c.rank; }).join(',') +
			' 最良=' + best.ev.hand + ' 推定' + best.ev.score +
			' 確定残' + confirmsLeft + ' 変更残' + changesLeft + (wantChange ? ' →変更' : ' →確定'));
		// 選択状態を目標に合わせる
		const target = wantChange
			? hand.filter(function (c) { return best.sub.indexOf(c) < 0; })
			: best.sub;
		const targetX = target.map(function (c) { return Math.round(c.btn.center.x); });
		for (let round = 0; round < 3; round++) {
			const cur = round === 0 ? hand : readHand(snap());
			let mismatch = 0;
			for (const c of cur) {
				const should = targetX.indexOf(Math.round(c.btn.center.x)) >= 0;
				if (should !== c.selected) { mismatch++; await tapBtn(c.btn); await sleepMs(500); }
			}
			if (!mismatch) break;
			await sleepMs(600);
		}
		await sleepMs(400);
		const s2 = snap();
		// ステージ終盤はゾーン (メンタル200) を使う
		if (!wantChange && confirmsLeft <= 2 &&
			s.texts.some(function (t) { return t.text === 'ステージ'; })) {
			const mentalT = s2.texts.find(t => /^\d+\/\d+$/.test(t.text.trim()));
			const mental = mentalT ? parseInt(mentalT.text) : null;
			const strongB = btn(s2, 'strongPlayOpenButton');
			if (strongB && mental != null && mental >= 450) {
				log('pokerProduce: ゾーン使用 メンタル' + mental);
				await tapBtn(strongB);
				await sleepMs(2500);
			}
		}
		const actB = wantChange ? btn(s2, 'changeButton') : btn(s2, 'openButton');
		await tapBtn(actB);
		await sleepMs(wantChange ? 3500 : 9000);
		return true;
	}

	// ---- 自主練ショップ ----
	function shopItems(s) {
		return (s.images || []).filter(function (i) {
			return /poker_joker_card\/\d+\.png/.test(i.file || '') && i.center &&
				i.center.y > 120 && i.center.y < 280 && i.center.x > 600;
		}).sort(function (a, b) { return a.center.x - b.center.x; });
	}
	function kokoroeScore(name, effect) {
		let score = 0;
		if (name.indexOf('登壇前の一呼吸') >= 0) score += 100000;
		if (name.indexOf('フィルムに焼き付く一瞬') >= 0) score += 60000;
		if (effect.indexOf('ポジション') >= 0 && effect.indexOf('同じ') >= 0) score += 50000;
		let m;
		if ((m = /テクニック[+＋](\d+)/.exec(effect))) score += parseInt(m[1], 10) * 10;
		if ((m = /センス[+＋](\d+)/.exec(effect))) score += parseInt(m[1], 10) * 120;
		if ((m = /センス[×x]([0-9.]+)/.exec(effect))) score += parseFloat(m[1]) * 4000;
		if ((m = /テクニック[×x]([0-9.]+)/.exec(effect))) score += parseFloat(m[1]) * 4000;
		if ((m = /経験(\d+)獲得/.exec(effect))) score += parseInt(m[1], 10);
		if (effect.indexOf('再発動') >= 0) score += 8000;
		if (effect.indexOf('メンタル') >= 0 && effect.indexOf('回復') >= 0) score += 2000;
		if (effect.indexOf('変更回数') >= 0) score += 3000;
		if (effect.indexOf('確定回数') >= 0) score += 5000;
		return score;
	}
	async function doShop() {
		result.shops++;
		for (let round = 0; round < 12; round++) {
			let s = snap();
			if (!s || !btn(s, 'leaveShopButton')) return;
			// 習得ポップアップを閉じる
			if (hasText(s, '心得を習得しました')) {
				await tapBtn(texBtn(s, 'poker_pop_close_button.png'));
				await sleepMs(1200);
				continue;
			}
			const owned = textAt(s, 495, 139, 40);
			const ownedN = owned ? parseInt(owned, 10) : 0;
			const exp = numText(s, 1071, 35, 60) || 0;
			const items = shopItems(s);
			const infos = [];
			for (const it of items) {
				await tapPt(it.center);
				await sleepMs(900);
				s = snap();
				const name = textAt(s, 418, 543, 120) || '';
				const effect = textAt(s, 555, 575, 220) || '';
				const cost = numText(s, it.center.x + 13, 216, 40);
				infos.push({ center: it.center, name: name, effect: effect, cost: cost, score: kokoroeScore(name, effect) });
			}
			log('pokerProduce: ショップ 所持' + ownedN + '/5 経験' + exp + ' ' +
				infos.map(function (i) { return i.name + '(' + i.cost + ',' + i.score + ',' + i.effect + ')'; }).join(' '));
			const buyable = infos.filter(function (i) {
				return i.cost != null && i.cost <= exp && i.score > 0 && result.bought.indexOf(i.name) < 0;
			})
				.sort(function (a, b) { return b.score / b.cost - a.score / a.cost; });
			if (ownedN < 5 && buyable.length && buyable[0].score / buyable[0].cost > 0.8) {
				const target = buyable[0];
				await tapPt(target.center);
				await sleepMs(900);
				s = snap();
				const pb = btn(s, 'pokerShopPurchaseButton');
				if (pb) {
					await tapBtn(pb);
					await sleepMs(2500);
					result.bought.push(target.name);
					log('pokerProduce: 心得購入 ' + target.name);
					continue;
				}
			}
			// リロード判断: 良いものが無く経験に余裕がある場合のみ
			const reloadCost = numText(s, 1028, 605, 40);
			if (ownedN < 5 && exp >= 900 && reloadCost != null && reloadCost <= 100 &&
				(!buyable.length || buyable[0].score < 3000)) {
				await tapBtn(btn(s, 'shopReloadButton'));
				await sleepMs(2500);
				continue;
			}
			break;
		}
		// 退店
		let s = snap();
		await tapBtn(btn(s, 'leaveShopButton'));
		await sleepMs(2000);
		s = snap();
		if (s && hasText(s, '自主練を終了してよろしいですか')) {
			await tapBtn(texBtn(s, 'poker_pop_ok_button.png'));
			await sleepMs(4000);
		}
	}

	// ---- 自由行動 ----
	async function doFreeAction(s) {
		result.freeActions++;
		const mental = numText(s, 1048, 38, 60);
		const exp = numText(s, 899, 35, 60) || 0;
		let choice = 'businessButton';
		if (mental != null && mental < 380) choice = 'restButton';
		else if (exp >= 700) choice = 'addCardButton';
		log('pokerProduce: 自由行動 メンタル' + mental + ' 経験' + exp + ' → ' + choice);
		const wantText = choice === 'restButton' ? 'メンタルを回復' :
			choice === 'businessButton' ? 'メンタルを消費' : 'フォトライブラリーに新しい';
		for (const seq of [undefined, 'touch', 'mouse', 'pointer']) {
			const cur = snap();
			if (hasText(cur, wantText)) break;
			await tapBtn(btn(cur, choice), seq);
			await sleepMs(1200);
		}
		s = snap();
		const ok = await tapUntil(btn(s, 'freeTimeActButton'), function (x) {
			return hasText(x, '確認') || !!btn(x, 'goToBusinessButton') || !!btn(x, 'decisionButton') ||
				!btn(x, 'freeTimeActButton');
		});
		if (!ok) { result.error = 'free-action-stuck'; return; }
		// 確認ダイアログ
		s = snap();
		if (hasText(s, '確認') && texBtn(s, 'poker_pop_ok_button.png')) {
			await tapBtn(texBtn(s, 'poker_pop_ok_button.png'));
			await sleepMs(4000);
			s = snap();
		}
		// 営業選択
		if (btn(s, 'goToBusinessButton')) {
			// 雑誌インタビュー = 最も右のカード
			const cards = allBtns(s).filter(function (b) {
				return b.center && b.center.y > 150 && b.center.y < 480 && b.center.x > 400 && !b.name;
			}).sort(function (a, b) { return b.center.x - a.center.x; });
			if (cards.length) { await tapBtn(cards[0]); await sleepMs(1000); }
			s = snap();
			await tapBtn(btn(s, 'goToBusinessButton'));
			await sleepMs(6000);
			return;
		}
		// カード追加選択
		if (btn(s, 'decisionButton')) {
			await doCardAdd(s);
			return;
		}
		await sleepMs(3000);
	}
	async function doCardAdd(s) {
		const cards = allBtns(s).filter(function (b) {
			return b.center && /^tex:\d+_\d\d\.png$/.test(b.id || '') && b.center.y > 120 && b.center.y < 500;
		});
		const scored = cards.map(function (b) {
			const rank = parseInt(/_(\d\d)\.png$/.exec(b.id)[1], 10);
			let score = rankPoint(rank);
			for (const img of s.images || []) {
				if (!img.center || Math.abs(img.center.x - b.center.x) > 60 || Math.abs(img.center.y - b.center.y) > 90) continue;
				const f = img.file || '';
				if (f.indexOf('add_multiplier') >= 0) score += 100;
				else if (f.indexOf('double_card') >= 0) score += 80;
				else if (f.indexOf('almighty') >= 0) score += 70;
				else if (f.indexOf('card_effect_label_') >= 0) score += 50;
			}
			return { btn: b, score: score };
		}).sort(function (a, b) { return b.score - a.score; });
		for (const c of scored.slice(0, 2)) { await tapBtn(c.btn); await sleepMs(900); }
		s = snap();
		await tapBtn(btn(s, 'decisionButton'));
		await sleepMs(6000);
		log('pokerProduce: カード追加完了');
	}

	// ---- メインループ ----
	log('pokerProduce: 開始 mode=' + mode);
	let stall = 0;
	let lastSig = '';
	for (let step = 0; step < 3000; step++) {
		if (Date.now() > deadline) { result.stopped = 'maxMinutes'; break; }
		const s = snap();
		if (!s) { await sleepMs(2000); continue; }
		if (hasText(s, 'エラーが発生しました')) { result.error = 'error-dialog'; break; }
		const path = s.scene && s.scene.path;
		// プロデュース終了: ホーム等へ戻った
		if (path && path !== '/283StageProduce') {
			if (path === '/home' || path === '/produceReady' || path === '/283StageHome') { result.stopped = 'produce-end:' + path; break; }
			await sleepMs(2000);
			continue;
		}
		// コミュシーン
		if (btn(s, 'skipButton')) {
			await tapBtn(btn(s, 'skipButton'));
			await sleepMs(3000);
			continue;
		}
		// チュートリアル
		const tut = (s.images || []).some(function (i) { return /tutorial\//.test(i.file || ''); });
		if (tut) {
			const nb = texBtn(s, 'poker_next_button.png') || texBtn(s, 'poker_pop_close_button.png');
			if (nb) { await tapBtn(nb); await sleepMs(1200); continue; }
			await tapPt({ x: 568, y: 534 });
			await sleepMs(1200);
			continue;
		}
		// 各種ポップアップ
		if (hasText(s, '心得を習得しました')) {
			await tapBtn(texBtn(s, 'poker_pop_close_button.png'));
			await sleepMs(1200);
			continue;
		}
		if (hasText(s, '自主練を終了してよろしいですか')) {
			await tapBtn(texBtn(s, 'poker_pop_ok_button.png'));
			await sleepMs(4000);
			continue;
		}
		// 結果画面
		if (hasText(s, '結果') && textAt(s, 91, 35, 40) === '結果') {
			const total = textAt(s, 361, 144, 80);
			log('pokerProduce: 結果 ' + total + 'pt');
			const okB = allBtns(s).filter(function (b) {
				return b.center && b.center.x > 900 && b.center.y > 520;
			})[0] || texBtn(s, 'ok_button.png');
			await tapBtn(okB);
			await sleepMs(5000);
			result.weeks++;
			continue;
		}
		// ポーカー画面
		if (btn(s, 'openButton') && readHand(s).length) {
			await playTurn(s);
			continue;
		}
		// ショップ内
		if (btn(s, 'leaveShopButton')) { await doShop(); continue; }
		// ショップ入口 (レッスン/ステージ入口と同時に出ることがあるので後回し)
		if (btn(s, 'goToShopButton') && btn(s, 'shopSkipButton')) {
			const ok = await tapUntil(btn(s, 'goToShopButton'), function (x) { return !!btn(x, 'leaveShopButton'); });
			if (!ok) { log('pokerProduce: ショップ入口で停滞、再判定'); await sleepMs(3000); }
			continue;
		}
		// レッスン入口
		if (btn(s, 'pokerLessonStartButton') && btn(s, 'vocalButton')) {
			result.lessons++;
			const genre = ['vocalButton', 'danceButton', 'visualButton'][mode - 1];
			if (btn(s, genre)) { await tapBtn(btn(s, genre)); await sleepMs(800); }
			const s2 = snap();
			const ok = await tapUntil(btn(s2, 'pokerLessonStartButton'), function (x) { return !!btn(x, 'openButton'); });
			if (!ok) { log('pokerProduce: レッスン入口で停滞、再判定'); await sleepMs(3000); }
			continue;
		}
		// ステージ入口
		if (btn(s, 'pokerLiveStartButton') && btn(s, 'pokerChangeStageEffectButton')) {
			result.stages++;
			const eff = (s.texts || []).map(function (t) { return t.text; }).join(' ');
			log('pokerProduce: ステージ開始 ' + eff.slice(0, 120));
			// 役限定・変更0等の不利効果は経験値で変更を試みる (1入口1回)
			if (/1種類の役しか|変更回数が0|合計ランクが30以下|裏向きで配られる/.test(eff) && state.effectChangeTried !== eff) {
				state.effectChangeTried = eff;
				log('pokerProduce: 不利効果のため効果変更を試行');
				await tapBtn(btn(s, 'pokerChangeStageEffectButton'));
				await sleepMs(2500);
				continue;
			}
			const ok = await tapUntil(btn(s, 'pokerLiveStartButton'), function (x) { return !!btn(x, 'openButton'); });
			if (!ok) { log('pokerProduce: ステージ入口で停滞、再判定'); await sleepMs(3000); }
			continue;
		}
		// カード追加選択オーバーレイ (自由行動画面の上に出る)
		if (btn(s, 'decisionButton') && hasText(s, 'フォトカードを')) {
			await doCardAdd(s);
			continue;
		}
		// 営業選択オーバーレイ
		if (btn(s, 'goToBusinessButton')) {
			const cards = allBtns(s).filter(function (b) {
				return b.center && b.center.y > 150 && b.center.y < 480 && b.center.x > 400 && !b.name;
			}).sort(function (a, b) { return b.center.x - a.center.x; });
			if (cards.length) { await tapBtn(cards[0]); await sleepMs(1000); }
			const s2 = snap();
			await tapBtn(btn(s2, 'goToBusinessButton'));
			await sleepMs(6000);
			continue;
		}
		// 自由行動
		if (btn(s, 'freeTimeActButton') && btn(s, 'businessButton')) {
			await doFreeAction(s);
			if (result.error) break;
			continue;
		}
		// 営業延長などの確認ダイアログ: OK で進める
		if (texBtn(s, 'poker_pop_ok_button.png')) {
			await tapBtn(texBtn(s, 'poker_pop_ok_button.png'));
			await sleepMs(4000);
			continue;
		}
		if (texBtn(s, 'poker_pop_close_button.png')) {
			await tapBtn(texBtn(s, 'poker_pop_close_button.png'));
			await sleepMs(2000);
			continue;
		}
		// 未知画面: シグネチャで停滞検出
		const sig = path + '|' + allBtns(s).map(function (b) { return b.name || b.id; }).join(',');
		if (sig === lastSig) {
			if (++stall >= 8) {
				result.error = 'unknown-screen';
				log('pokerProduce: 未知画面で停止 ' + sig.slice(0, 200) + ' texts=' +
					(s.texts || []).map(function (t) { return t.text; }).join(' | ').slice(0, 300));
				break;
			}
		} else { stall = 0; lastSig = sig; }
		await sleepMs(2500);
	}
	log('pokerProduce: 終了 ' + JSON.stringify(result));
	return result;
}
pokerProduce.args = {
	mode: 'int[1]',
	maxMinutes: 'int[180]',
};
