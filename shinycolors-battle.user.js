/// <reference path="./sc-probe.d.ts" />
// ==UserScript==
// @name         sc-battle (ShinyColors auto battle via __scProbe) [template]
// @namespace    local.sc-probe
// @version      0.1.0
// @description  __scProbe を使ってシャニマスのバトルを自動で回すための雛形。骨組みのみで、戦略は tick() に自分で書く
// @match        https://shinycolors.enza.fun/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
	'use strict';

	if (typeof unsafeWindow === "object") {
		var window = unsafeWindow;
	} else {
		var window = globalThis.window;
	}

	// ------------------------------------------------------ sc-battle 雛形
	// 前提: shinycolors-pixi-probe.user.js (__scProbe) が同じページに
	// 入っていること。画面の取得と操作は __scProbe 経由で行う。
	//
	// これは骨組みだけの雛形:
	//   - 一定間隔で __scProbe.snapshotWithTree() を取るループ
	//   - start / stop / status のライフサイクル
	//   - 画面左下のバッジ、Alt+Shift+B (開始/停止) と Esc (停止)
	// 戦略 (何を見て何を押すか) は tick() の TODO 部分に書くこと。
	//
	// 使い方:
	//   __scBattle.start()          開始
	//   __scBattle.stop()           停止
	//   __scBattle.status()         状態と直近ログ
	//   __scBattle.config           設定 (pollMs / maxMinutes / gamemode / plan / trend / stats / memory)
	const VERSION = '0.1.0';

	const config = {
		pollMs: 700,     // snapshot を取る間隔
		maxMinutes: 30,  // ハードリミット (分)。過ぎたら自動停止
		gamemode: 0,     // 0 = オーディション / 1 = フェス。ツリー path は内部で切り替える
		// ---- 戦略 (攻略Wikiの定石を反映。詳細は planTarget / memoryLaJudge)
		plan: 'trend1',    // 審査員の狙い方: 'auto' | 'spec' (従来どおり特化) | 'trend1' | 'trend2'
		trend: null,     // 流行順 (1位→3位の属性コード。例 ['da','vo','vi'])。
		// プロデュース中は sc-auto が produceState の流行を渡す。
		// null の間は特化狙い (従来動作)
		stats: null,     // P 本人のステータス {vo, da, vi}。札の予測アピール計算用。
		// プロデュース中は sc-auto が produceState の status を渡す。
		// null の間は特化札優先 (従来動作)
		memory: 'la',    // 思い出アピール: 'la' = 増加幅で審査員のゲージが満杯になる
		// 時だけ撃つ (LA 用) / 'now' = 溜まったら即撃ち (従来)
		cardDetail: true,  // 手札を1枚ずつタップし、詳細 (実倍率・基礎能力・バフ%) を
		// 読んで予測アピールに使う。アイコンは属性しか表さないため、
		// 同倍率仮定 (フォールバック) より正確になる
		judgeDetail: true, // 開始時に審査員詳細ダイアログから興味値の実数 (現在/最大) を読む
	};

	const S = {
		running: false,
		loopGen: 0,      // ループ世代 (start/stop で増やし、古いループを終了させる)
		startedAt: 0,
		ticks: 0,
		deckBusy: false, // デッキ取得中 (一時停止を開いている間は tick しない)
		judgeBusy: false, // 審査員詳細の取得中 (ダイアログを開いている間は tick しない)
		log: [],         // {at, msg} 直近100件
		stopReason: null,
	};

	function now() { return Date.now(); }
	function ts() { return new Date().toTimeString().slice(0, 8); }
	const console = __scProbe.getConsole();
	function blog(msg) {
		const at = ts();
		S.log.push({ at: at, msg: msg });
		if (S.log.length > 100) S.log.shift();
		try { console.log('[sc-battle]', msg); } catch (e) { /* noop */ }
		// HLUI がある時は log セクションにも積む
		try { if (hluiTab) hluiTab.pushUi([{ text: at + ' ' + msg, tag: 'p' }], 'log'); } catch (e) { /* noop */ }
		renderBadge();
	}

	/**
	 * @param {ScBounds} bounds 
	 * @returns {ScPoint}
	 */
	function bound2center(bounds) {
		return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
	}

	function sleep(ms) {
		return new Promise((resolve, reject) => {
			setTimeout(resolve, ms)
		})
	}
	/**
	 * @param {ScTreeNode} tree 
	 * @param {string} path 
	 * @returns {ScTreeNode}
	 */
	function treePath(tree, path) {
		// 辿れない場合は null を返す (例外にしない)。遷移中やスキル詳細を
		// 開いた直後はツリーの形が変わり、末端の子が無いことがある
		path.split("/").slice(1).forEach(e => {
			tree = tree && tree.children ? tree.children[e] : null;
		})
		return tree || null;
	}

	// テンプレート解決 ({i} → 審査員インデックス 0〜2)
	function pathOf(template, i) {
		return template.replace('{i}', i);
	}

	// バトル画面のツリー path (内部保持。config.gamemode で切り替える)
	const PATHS = {
		0: { // オーディション
			skillLayer: '/0/0/8',         // スキル選択レイヤー (visible 判定)
			skillBase: '/0/0/8/5',        // 手札スキルの親ノード
			judge: '/0/0/4/{i}/0',        // 審査員 (タップ対象)
			judgeGauge: '/0/0/4/{i}/0/2', // 審査員の興味ゲージ
		},
		1: { // フェス (2026-11-16 実機スナップショット2件で同定。
			// test/fixtures/fes-concert.json = ターン開始時、
			// fes-concert2.json = 札選択中。2026-11-13/14 の fes スナップ
			// ショットとも構造は一致)
			skillLayer: '/0/0/9',         // 下部スキル UI レイヤー (visible 判定)
			skillBase: '/0/0/9/7',        // 手札スキルの親ノード (札は {1,2,3}、
			// {4} は思い出ゲージ付き札で skillIcon を持たない。
			// アイコンは各札の子 {3})
			judge: '/0/0/5/{i}/0',        // 審査員 (タップ対象。judgeList は /0/0/5、
			// {i} の子 {1}/{2} はリアクション/矢印で
			// インデックスがずれるが、本体 {0} は安定)
			judgeGauge: '/0/0/5/{i}/0/3', // 審査員の興味ゲージ (中身は /3/1 の
			// interesting_gauge.png。% テキストは /4/1、
			// trend_order は /9/0)
		},
	};
	function currentPaths() {
		return PATHS[config.gamemode] || PATHS[0];
	}

	// ------------------------------------------------------------ デッキ取得
	// オーディションでは、キャラ ID (concert_card のファイル名) は使用中の
	// キャラ依存で変わるため固定値で持たず、右上の一時停止ボタン >
	// 「スキル」タブの UI から読み取る (2026-11-16 実機スナップショット
	// test/fixtures/produce-battle-pause-skilltab.json で構造を確認):
	//   - ダイアログは pauseButton で開き、resumeButton で閉じる
	//   - ヘッダー (/3) に P 本人のメンタルと Vo/Da/Vi がアイコン+数値で出る
	//   - スキル一覧は「プロデュースアイドル所持スキル」「サポートアイドル
	//     所持スキル」の見出しの下に skill_card_base が並び、各札の中に
	//     持ち主の concert_card と属性アイコン (active_skills/icon) がある
	//   - 札をタップすると詳細 (名前 / 倍率 / 基礎能力+バフ%) が別途出る
	function snapNow() {
		const p = probe();
		if (!p) return null;
		try {
			return typeof p.snapshotWithTree === 'function'
				? p.snapshotWithTree() : p.snapshot();
		} catch (e) { return null; }
	}
	const FES_ROLE_NAMES = ['リーダー', 'ボーカル担当', 'センター',
		'ダンス担当', 'ビジュアル担当'];
	function hasDeckHeaders(snap) {
		const texts = snap.texts || [];
		if (texts.some(function (t) {
			return t.text === 'プロデュースアイドル所持スキル' ||
				t.text === 'サポートアイドル所持スキル';
		})) return true;
		// フェス: 役割ラベル5つが揃えばデッキ一覧 (スキルタブ) とみなす
		return FES_ROLE_NAMES.every(function (name) {
			return texts.some(function (t) { return t.text === name; });
		});
	}
	// スキルタブのスナップショットから {stats, mental, produceCard, skills}
	// を組み立てる。prefix はダイアログのルート path (任意)。
	function parseDeck(snap, prefix) {
		const inDlg = function (e) {
			return !prefix || (e.path && e.path.indexOf(prefix) === 0);
		};
		const texts = (snap.texts || []).filter(inDlg);
		const images = (snap.images || []).filter(inDlg);
		const info = { stats: null, mental: null, produceCard: null, skills: [] };
		const stat = {};
		[['vocal', 'vo'], ['dance', 'da'], ['visual', 'vi']].forEach(function (pair) {
			const icon = images.find(function (e) {
				return e.file === 'icon_status_' + pair[0] + '.png';
			});
			if (!icon || !icon.path) return;
			const parent = icon.path.replace(/\/[^/]+$/, '');
			const t = texts.find(function (e) {
				return e.path && e.path.indexOf(parent + '/') === 0 &&
					/^\d+$/.test(e.text);
			});
			if (t) stat[pair[1]] = parseInt(t.text, 10);
		});
		if (stat.vo != null && stat.da != null && stat.vi != null) {
			info.stats = stat;
		}
		const mIcon = images.find(function (e) {
			return e.file === 'icon_status_mental.png';
		});
		if (mIcon && mIcon.path) {
			const mp = mIcon.path.replace(/\/[^/]+$/, '');
			const mt = texts.find(function (e) {
				return e.path && e.path.indexOf(mp + '/') === 0 &&
					/^\d+\/\d+$/.test(e.text);
			});
			if (mt) {
				const mm = mt.text.split('/');
				info.mental = { cur: parseInt(mm[0], 10), max: parseInt(mm[1], 10) };
			}
		}
		const heads = texts.filter(function (e) {
			return e.text === 'プロデュースアイドル所持スキル' ||
				e.text === 'サポートアイドル所持スキル';
		}).map(function (e) {
			return {
				owner: e.text.indexOf('プロデュース') === 0 ? 'produce' : 'support',
				y: e.center.y,
			};
		}).sort(function (a, b) { return a.y - b.y; });
		images.filter(function (e) { return e.file === 'skill_card_base.png'; })
			.forEach(function (base) {
				let sec = null;
				heads.forEach(function (h) { if (h.y < base.center.y) sec = h; });
				if (!sec) return; // 見出しより上は思い出カードなど。対象外
				const hw = base.bounds ? base.bounds.width / 2 : 110;
				const hh = base.bounds ? base.bounds.height / 2 : 45;
				const inside = images.filter(function (e) {
					return e !== base && e.center &&
						Math.abs(e.center.x - base.center.x) <= hw &&
						Math.abs(e.center.y - base.center.y) <= hh;
				});
				const ownerImg = inside.find(function (e) {
					return e.file.indexOf('concert_card/') >= 0;
				});
				const iconImg = inside.find(function (e) {
					return /active_skills\/icon\/1000\d\.png/.test(e.file);
				});
				if (!ownerImg || !iconImg) return;
				const attr = parseInt(/1000(\d)\.png/.exec(iconImg.file)[1], 10);
				info.skills.push({
					owner: sec.owner, card: ownerImg.file,
					attr: attr, center: base.center,
				});
				if (sec.owner === 'produce' && !info.produceCard) {
					info.produceCard = ownerImg.file;
				}
			});
		if (!heads.length) {
			// フェス: 札は …/1/{役割}/1/{枠}/0 に並ぶ。owner は役割名。
			// 属性アイコンが 10001〜10003 以外 (10018 等) の札も落とさず、
			// attr: null で保持する (打ち分け側は属性不明として扱える)。
			const fes = [];
			images.filter(function (e) { return e.file === 'skill_card_base.png'; })
				.forEach(function (base) {
					const m = /\/1\/(\d)\/1\/(\d)\/0$/.exec(base.path || '');
					if (!m) return;
					const role = parseInt(m[1], 10);
					if (!FES_ROLE_NAMES[role]) return;
					const hw = base.bounds ? base.bounds.width / 2 : 110;
					const hh = base.bounds ? base.bounds.height / 2 : 45;
					const inside = images.filter(function (e) {
						return e !== base && e.center &&
							Math.abs(e.center.x - base.center.x) <= hw &&
							Math.abs(e.center.y - base.center.y) <= hh;
					});
					const ownerImg = inside.find(function (e) {
						return e.file.indexOf('concert_card/') >= 0;
					});
					if (!ownerImg) return;
					const iconImg = inside.find(function (e) {
						return /active_skills\/icon\/100\d+\.png/.test(e.file);
					});
					const am = iconImg &&
						/active_skills\/icon\/1000(\d)\.png/.exec(iconImg.file);
					fes.push({
						owner: FES_ROLE_NAMES[role], card: ownerImg.file,
						attr: am ? parseInt(am[1], 10) : null,
						center: base.center,
						role: role, slot: parseInt(m[2], 10),
					});
				});
			fes.sort(function (a, b) {
				return a.role - b.role || a.slot - b.slot;
			});
			fes.forEach(function (sk) {
				delete sk.role; delete sk.slot;
				info.skills.push(sk);
			});
		}
		if (heads.length) {
			info.skills.sort(function (a, b) {
				if (a.owner !== b.owner) return a.owner === 'produce' ? -1 : 1;
				return a.center.x - b.center.x;
			});
		}
		return info;
	}

	// バトル操作の実装クラス。生成したインスタンスを battleUtil として
	// 従来どおり公開する (__battleUtil / __scBattle.battleUtil)。
	class BattleUtil {
		constructor() {
			/**
			 * @type {ScBattleState}
			 */
			this.state = {
				judge: {
					1: {},
					2: {},
					3: {},
				},
				skills: [],
				turn: 0,           // ゲートを通過したターン数
				seen: {},          // 在席を確認した審査員 (予備)
			};

			this.mode = 2; // vo da vi

			this.lastfail = 0;

			// 一時停止 > スキルタブから取得した使用中キャラとデッキ。
			// {stats:{vo,da,vi}, mental:{cur,max}, produceCard,
			//  skills:[{owner:'produce'|'support', card, attr, center}]}
			// start 時に1回だけ取得し (オーディションのみ)、stop で null に戻す。
			this.deckInfo = null;

			// 審査員詳細ダイアログから読んだ興味値の実数 (審査員インデックス順)。
			// [{cur, max, attr}|null, ...]。start 時に1回だけ取得し、stop で null。
			// ゲージ幅プロキシと違い「現在 / 最大」がそのまま分かる (TA ロックは max/2)。
			this.judgeInfo = null;

			// フェス専用の読み取り結果 (gamemode=1 のみ)。
			// fesInfo: 直近スナップから読んだ {turn, turnLimit, memoryPct,
			// starMult, units, myStars, myMental}。run1turn のたびに更新する。
			// fesJudge: 審査員詳細から読んだフェス固有情報 (審査員順)。
			// [{reaction, evalRule, appealBonus, satisfactionBonus}|null, ...]
			this.fesInfo = null;
			this.fesJudge = null;

			// skill() が読み取った札詳細と skillIcon ノード
			// (従来は実行時に動的に付与していたもの)
			this.cardReads = null;
			this.__skills = null;
		}
		/**
		 * @param {ScSnapshotWithTree} snap 
		 */
		async run1turn(snap) {
			if (this.run1turn.locked) {
				return;
			}
			// ポーズ画面 (デッキ一覧) が開いていたら閉じて継続する。
			// 開いたままだと手札ゲートで全ターン見送りになり止まる
			if (this.pauseDialogShown(snap)) {
				blog('ポーズ画面が開いているため、閉じて継続する');
				const resumeBtn = (snap.buttons || []).find(function (b) {
					return b.name === 'resumeButton';
				});
				await __scProbe.tap(resumeBtn && resumeBtn.center ? resumeBtn.center : 'resumeButton');
				await sleep(500);
				return;
			}
			if (!snap.images.find(e => e.file.startsWith("active_skills/icon/100"))) {
				this.lastfail = Date.now();
				return;
			}
			const skillLayerNode = treePath(snap.tree, currentPaths().skillLayer);
			if (!skillLayerNode || !skillLayerNode.visible) {
				// レイヤー自体が無い (詳細を開いた直後などツリー再構成中)
				// 場合は、例外で tick を殺さず遷移中として見送る。以前は
				// undefined.visible で毎 tick 落ちて固まっていた
				if (!skillLayerNode && Date.now() - this.lastfail > 5000) {
					blog('スキルレイヤーがツリーに無い (gamemode ' + config.gamemode + ') ため見送る');
				}
				this.lastfail = Date.now();
				return;
			}
			if ((Date.now() - this.lastfail) < 1000) {
				return;
			}

			this.run1turn.locked = true;
			try {
				// 演出オーバーレイ (パッシブスキルのカットイン / ターン
				// 表示) が出ている間はゲーム側がタップを受け付けず、
				// そのまま叩くと壊れる。演出が終わるまで待ち、終わった
				// 時点のスナップで進める
				if (this.overlayBlockingShown(snap)) {
					const fresh = await this.waitOverlayEnd();
					const freshLayer = fresh && fresh.tree
						? treePath(fresh.tree, currentPaths().skillLayer) : null;
					if (!fresh || !fresh.images.find(e => e.file.startsWith("active_skills/icon/100")) ||
						!freshLayer || !freshLayer.visible) {
						this.lastfail = Date.now();
						this.run1turn.locked = false;
						blog('演出の終了を確認できず、このターンは見送る');
						return;
					}
					snap = fresh;
				}
				for (let ji = 0; ji < 3; ji++) {
					const gauge = treePath(snap.tree, pathOf(currentPaths().judgeGauge, ji));
					if (gauge && gauge.bounds) {
						this.state.judge[ji + 1].interesting = gauge.bounds.x > 0 ? gauge.bounds.width : 100
					}
				}
				this.state.turn++;
				if (config.gamemode === 1) {
					const fesInfo = this.fesInfoFromSnap(snap);
					if (fesInfo) this.fesInfo = fesInfo;
				}
				if (!!snap.images.find(e => e.file === "icon_heart_100.png")) {
					if (config.memory === 'now') {
						await this.mskill(snap)
					} else {
						// 'la': 思い出の増加幅を先に読み、スキル札の増加幅と
						// 合わせて LA の対象審査員と打ち手を skill 側で決める
						// フェスでは専用ルール (fesMemoryTarget) で判定する
						const fesMem = config.gamemode === 1 ? this.fesMemoryTarget() : null;
						if (fesMem !== null) {
							if (await this.selectMemory()) {
								blog('フェス思い出: 審査員' + fesMem + ' のゲージ ' +
									Math.round(this.state.judge[fesMem].interesting) +
									'%、思い出ゲージ 100% で発動');
								await this.fireMemory(snap, fesMem);
							}
						} else {
							const memPv = await this.peekMemoryLa();
							if (memPv !== undefined) await this.skill(snap, memPv);
						}
						// undefined は選択確認の失敗 (このターンは見送り済み)
					}
				} else {
					await this.skill(snap)
				}

			} finally {
				// 例外でも lock は必ず解放する (漏れると以降のターンが
				// 全て無言で見送られ、ログが途中で止まって見える)
				this.run1turn.locked = false;
			}
		}
		/**
		 * パッシブスキルのカットイン演出が出ているか。演出中は
		 * passive_skill_base_boke.png (ボケ背景) / _normal.png (帯) と
		 * concert_flash_line.png の全画面オーバーレイが被さり、
		 * ゲーム側がタップを受け付けない。
		 * @param {ScSnapshot} snap
		 */
		passiveCutinShown(snap) {
			return !!(snap && snap.images && snap.images.some(function (e) {
				return e.file && e.file.indexOf('passive_skill_base') === 0;
			}));
		}
		/**
		 * ターン表示演出 (concert_turn_disp: 帯と星の全画面アニメ)
		 * が出ているか。これも表示中はタップがブロックされる。
		 * @param {ScSnapshot} snap
		 */
		turnDispShown(snap) {
			return !!(snap && snap.images && snap.images.some(function (e) {
				return (e.file && e.file.indexOf('concert_turn_disp') >= 0) ||
					(e.path && e.path.indexOf('concert_turn_disp') >= 0);
			}));
		}
		/**
		 * タップをブロックする演出オーバーレイが出ているか
		 * (パッシブカットイン / ターン表示)。
		 * @param {ScSnapshot} snap
		 */
		/**
		 * ポーズ画面 (デッキ一覧) が開いているか。終了/再開ボタンと
		 * ポーズ用タブが揃っていることで判定する (ダイアログの
		 * ルート path はオーディション/フェスで違うため依存しない)
		 * @param {ScSnapshot} snap
		 * @returns {boolean}
		 */
		pauseDialogShown(snap) {
			const files = (snap.images || []).map(function (e) { return e.file; });
			return files.includes('resume_button.png') &&
				files.includes('end_button.png') &&
				files.some(function (f) { return f.indexOf('concert_pause_dialog_') === 0; });
		}
		overlayBlockingShown(snap) {
			return this.passiveCutinShown(snap) || this.turnDispShown(snap);
		}
		/**
		 * 演出オーバーレイが終わるまで待ち、終わった時点のスナップを
		 * 返す。約 10 秒待っても終わらなければ null。
		 * @returns {Promise<ScSnapshotWithTree|null>}
		 */
		async waitOverlayEnd() {
			for (let i = 0; i < 50; i++) {
				await sleep(200);
				const snap = snapNow();
				if (snap && !this.overlayBlockingShown(snap)) return snap;
			}
			return null;
		}
		/**
		 * LA 可能な審査員のうち、流行順位が最も高い者を返す。config.trend
		 * (1位→3位の属性コード) が読めていなければ null。
		 * @param {number[]} judges LA 可能な審査員番号
		 * @returns {number|null} 審査員番号 1〜3
		 */
		laTrendJudge(judges) {
			if (!config.trend || !config.trend.length) return null;
			const code = { 1: 'vo', 2: 'da', 3: 'vi' };
			let best = null;
			let bestRank = Infinity;
			for (let i = 0; i < judges.length; i++) {
				const rank = config.trend.indexOf(code[judges[i]]);
				if (rank >= 0 && rank < bestRank) { bestRank = rank; best = judges[i]; }
			}
			return best;
		}
		/**
		 * 思い出アピールの増加幅 (選択中プレビュー) から、LA で仕留める
		 * 対象を選ぶ。ゲージが満杯になる (preview がほぼ 100) 在席中の
		 * 審査員が複数いれば、流行順位が高い方を狙う。流行が読めていない
		 * ときは、旧計算方式でのダメージが最大になる者。旧計算では
		 * 自属性成分が Excellent で二重になるため、自属性の P ステータスが
		 * 大きい審査員ほどダメージが大きい (サポ分は不明なため P ステで
		 * 近似する)。stats が無ければ現在値が大きい方を優先する。
		 * いなければ null。
		 * @param {({cur: number, preview: number, increase: number}|null)[]} pv
		 *   gaugePreviews の戻り (審査員順)
		 * @returns {number|null} 審査員番号 1〜3
		 */
		memoryLaJudge(pv) {
			const fillable = [];
			for (let j = 1; j <= 3; j++) {
				const e = pv[j - 1];
				if (!e || e.preview < 99.9) continue;
				if (!this.judgePresent(j)) continue;
				fillable.push(j);
			}
			if (!fillable.length) return null;
			const tj = this.laTrendJudge(fillable);
			if (tj != null) return tj;
			let best = null;
			let bestVal = -Infinity;
			for (let k = 0; k < fillable.length; k++) {
				const j2 = fillable[k];
				const val = config.stats
					? [config.stats.vo, config.stats.da, config.stats.vi][j2 - 1]
					: pv[j2 - 1].cur;
				if (val != null && val > bestVal) { bestVal = val; best = j2; }
			}
			return best;
		}
		/**
		 * スナップショットから流行順を読む。各審査員のサブツリーに
		 * judge_image_<属性>.png と trend_order_<順位>.png が対で入っている
		 * (オーディション: /0/0/4/{i}/0 配下、フェス: /0/0/5/{i}/0 配下。
		 * trend_order の相対位置はモードで違うため、審査員ルートの
		 * プレフィックスで対応付ける)。
		 * @param {ScSnapshot} snap
		 * @returns {string[]|null} 1位→3位の属性コード (例 ['da','vo','vi'])。
		 *   3つ揃わなければ null
		 */
		trendFromSnap(snap) {
			const codeOf = { vocal: 'vo', dance: 'da', visual: 'vi' };
			const judges = []; // { root, code }
			(snap.images || []).forEach(function (e) {
				const m = /^judge_image_(vocal|dance|visual)\.png$/.exec(e.file || '');
				if (m) judges.push({ root: e.path.replace(/\/[^/]+$/, ''), code: codeOf[m[1]] });
			});
			if (judges.length !== 3) return null;
			const trend = [null, null, null];
			let ok = true;
			(snap.images || []).forEach(function (e) {
				const m = /^trend_order_([123])\.png$/.exec(e.file || '');
				if (!m) return;
				const j = judges.find(function (jj) { return e.path.indexOf(jj.root + '/') === 0; });
				if (!j || trend[Number(m[1]) - 1]) { ok = false; return; }
				trend[Number(m[1]) - 1] = j.code;
			});
			if (!ok || trend.some(function (c) { return !c; })) return null;
			if (new Set(trend).size !== 3) return null;
			return trend;
		}
		/**
		 * 流行順をスナップショットから読んで config.trend に反映する。
		 * 読めなければ既存の config.trend をそのまま残す。
		 * @param {ScSnapshot} [snap] 省略時は現在画面を撮る
		 * @returns {string[]|null} 反映した流行順、または null
		 */
		readTrend(snap) {
			let t = null;
			try {
				t = this.trendFromSnap(snap || snapNow());
			} catch (e) { /* 遷移中などは次回に */ }
			if (t) {
				config.trend = t;
				blog('流行: ' + t.join(' > '));
			}
			return t;
		}
		/**
		 * 本命審査員 (番号 1=Vo / 2=Da / 3=Vi)。戦略は TA から組むのが定石:
		 * 流1TA が基本、特化が流2位なら Excellent で流2TA を取りにいく、
		 * 特化が流3位の週は流3TA が基本非推奨なので流1を狙う。
		 * config.plan = 'spec' または trend 未設定なら従来どおり特化審査員。
		 * config.plan = 'trend1' / 'trend2' で固定もできる。
		 */
		planTarget() {
			if (config.plan === 'spec' || !config.trend) return this.mode;
			const num = { vo: 1, da: 2, vi: 3 };
			const judgeOf = {}; // 流行順位 -> 審査員番号
			const rankOf = {};  // 属性コード -> 流行順位
			config.trend.forEach(function (code, i) {
				rankOf[code] = i + 1;
				if (num[code]) judgeOf[i + 1] = num[code];
			});
			if (config.plan === 'trend1') return judgeOf[1] || this.mode;
			if (config.plan === 'trend2') return judgeOf[2] || this.mode;
			// auto
			const myCode = { 1: 'vo', 2: 'da', 3: 'vi' }[this.mode];
			if (rankOf[myCode] === 2) return judgeOf[2] || this.mode;
			return judgeOf[1] || this.mode;
		}
		/**
		 * 審査員が在席しているか。基本はゲージ幅プロキシ (state.judge) で
		 * 判断し、審査員詳細の実数 (judgeInfo) があって現在値が最大に
		 * 達していれば退場として扱う。
		 * @param {number} j 審査員番号 1〜3
		 */
		judgePresent(j) {
			if (this.judgeInfo && this.judgeInfo[j - 1] &&
				this.judgeInfo[j - 1].cur >= this.judgeInfo[j - 1].max) return false;
			return this.state.judge[j].interesting !== 100;
		}
		/**
		 * 実際にアピールする審査員。本命が退場済みなら流行順 → 番号順に
		 * 在席している審査員を選ぶ。誰もいなければ null。
		 */
		pickJudge() {
			const order = [this.planTarget()];
			if (config.trend && config.plan !== 'spec') {
				const num = { vo: 1, da: 2, vi: 3 };
				config.trend.forEach(function (code) {
					if (num[code] && order.indexOf(num[code]) < 0) order.push(num[code]);
				});
			}
			[1, 2, 3].forEach(function (j) {
				if (order.indexOf(j) < 0) order.push(j);
			});
			for (let i = 0; i < order.length; i++) {
				if (this.judgePresent(order[i])) return order[i];
			}
			return null;
		}
		/**
		 * アピール先の審査員をタップする (pickJudge で選んだ審査員)。
		 * force を渡すと、その審査員を直接狙う (思い出の LA 狙い用)。
		 * @param {ScSnapshotWithTree} snap
		 * @param {number} [force] 審査員番号 1〜3
		 */
		async tapJudge(snap, force) {
			const target = force || this.pickJudge();
			if (target === null) return;
			await __scProbe.tap(bound2center(treePath(snap.tree, pathOf(currentPaths().judge, target - 1)).bounds))
		}
		/**
		 * @param {ScSnapshotWithTree} snap
		 * @param {({cur: number, preview: number, increase: number}|null)[]|null} [memPv]
		 *   思い出アピールの増加幅 (peekMemoryLa の読み)。渡された場合は
		 *   スキル札と合わせて LA の対象審査員と打ち手を決める
		 */
		async skill(snap, memPv) {
			console.log("B");

			const skillbase = treePath(snap.tree, currentPaths().skillBase);
			const skills = []
			skillbase.children.forEach(e => {
				const f = e.children.find(e => e && e.name === "skillIcon" && e.texture)
				f && skills.push(f)
			})
			this.__skills = skills

			// 札の選択: 属性ラベルではなく予測アピールで決める (攻略Wikiの結論)。
			// 基礎値は「札の属性のステータス」から計算され、Excellent は後段の
			// 2 倍にすぎないため、1極特化では特化札の不一致撃ちが同属性札に勝つ。
			// 第一経路は各札の詳細読み (実倍率・基礎能力・バフを使う)。
			// フォールバックは同倍率仮定: 基礎値を P 本人のステータス
			// (config.stats) の 2 倍で近似する (サポ合計分は含まない)。
			// 同点なら特化札 → 属性番号順。stats も無い場面では特化札優先。
			// 対象審査員はプランで固定する (手札が別属性でも対象は変えない)。
			const target = this.pickJudge();
			// 思い出で仕留められる審査員 (在席中・増加幅でゲージ満杯)
			const memFillable = [];
			if (memPv) {
				for (let j = 1; j <= 3; j++) {
					const e = memPv[j - 1];
					if (e && e.preview >= 99.9 && this.judgePresent(j)) memFillable.push(j);
				}
			}
			// 思い出だけで打ち手が確定する場合は、札詳細を読まずに撃つ:
			// 流行が読めていない (思い出単独の判断に委ねる) か、思い出で
			// 仕留められる審査員の中に流行 1位がいる場合。どちらも対象は
			// 思い出で仕留められ、思い出が優先される
			if (memFillable.length && memPv) {
				const tj = this.laTrendJudge(memFillable);
				const trendless = !config.trend || !config.trend.length;
				if (trendless || (tj !== null &&
					config.trend[0] === { 1: 'vo', 2: 'da', 3: 'vi' }[tj])) {
					const mj = this.memoryLaJudge(memPv);
					if (mj !== null) {
						blog('LA 狙い: 審査員' + mj + ' (増加幅でゲージ満杯)');
						await this.fireMemory(snap, mj);
						return;
					}
				}
			}
			const texOf = (e) => e.texture.textureCacheIds[0];
			const attrOf = (e) => {
				const m = /active_skills\/icon\/1000(\d)\.png/.exec(texOf(e) || '');
				return m ? parseInt(m[1], 10) : null;
			};
			// 調査用: ゲージプレビューの読み (cur/pv/inc) を1行に整形する
			const pvDump = function (list) {
				if (!list) return 'null';
				return list.map(function (p, i) {
					return ['Vo', 'Da', 'Vi'][i] + ':' + (p
						? 'cur' + p.cur + '/pv' + p.preview + '/inc' + p.increase
						: '-');
				}).join(' ');
			};
			// プレビューが壊れている (増加幅が負) かの判定。満杯の審査員
			// (倒した直後) はプレビュー層が満杯に追いつかず負に見えるが、
			// その審査員のプレビューは対象判定でも LA 判定でも使わない
			// ので、負チェックからは除く (2026-11-24 実機ログで確認)
			const pvBroken = function (list) {
				return !!list && list.some(function (p) {
					return p && p.cur < 99.9 && p.increase < 0;
				});
			};
			let skill = null;
			let tapped = false;
			let laJudge = null; // LA 判定で決まった審査員 (通常は null = プラン対象)
			// 札の詳細読み: 手札アイコン (10001〜10003) は属性しか表さず、
			// 実倍率はタップ後の詳細でしか読めない。各札をタップして詳細
			// (名前 / 効果文の倍率 / 基礎能力値 / バフ%) を読み、
			// 予測 = 基礎能力 × (1 + バフ) × 倍率 × Excellent (一致で 2) で選ぶ。
			// 全札読めた場合のみこの経路を使い、読めなければ下の同倍率仮定
			// (フォールバック) に落とす。
			// 併せて、選択中の画面から審査員ゲージの増加幅 (プレビュー) も
			// 読む。全札で対象審査員の増加幅が読めた場合は、計算式ではなく
			// ゲーム表示そのもの (実増加幅) で選ぶ。ただし増加幅が全札で
			// 完全に一致する場合は計算式に戻す (カンスト時の弱い札回避)。
			if (config.cardDetail && target !== null && skills.length) {
				const reads = [];
				let allRead = true;
				let attrUnknown = 0;
				for (const e of skills) {
					const d = await this.readCardDetail(e);
					if (!d) { allRead = false; blog('札詳細: 詳細が読めない札があるため、詳細読みを中止する'); break; }
					// 属性は手札アイコン (10001〜10003) から引くが、フェスの
					// 10018 等アイコンだけでは分からない札がある。その場合は
					// 詳細パネルの属性アイコンから補う。どちらでも分から
					// ない札は読み全体を棄却せず、属性 0 (= どの審査員とも
					// 一致しない) として Excellent なしで計算に使う
					const a = attrOf(e) || d.attr || 0;
					if (a === 0) attrUnknown++;
					let pv = this.gaugePreviews(snapNow());
					// プレビューが選択に追いついていない (増加幅が負 = 前の
					// 表示のまま) なら少し待って読み直し、それでも負なら
					// この読みは壊れているのでフォールバックに倒す。
					// 満杯の審査員の負は pvBroken が除く
					if (pvBroken(pv)) {
						const pvFirst = pv;
						await sleep(300);
						pv = this.gaugePreviews(snapNow());
						if (pvBroken(pv)) {
							blog('札詳細: 増加幅が負のままのため、詳細読みを中止する');
							// 調査用: どの審査員がどれだけ負か、1回目と
							// 2回目で変わるか (前の表示の残りか、実減少か、
							// レイヤーの取り違えか) を切り分ける材料を残す
							blog('札詳細デバッグ: ' + (reads.length + 1) + '枚目 ' +
								(d.name || '?') + ' / gamemode ' + config.gamemode +
								' / turn ' + this.state.turn + ' / 対象 ' + target +
								' / 1回目 ' + pvDump(pvFirst) + ' / 2回目 ' + pvDump(pv));
							allRead = false; break;
						}
					}
					reads.push({
						e: e, attr: a, detail: d, previews: pv,
						score: d.base * (1 + d.buff / 100) * d.multiplier * (a === target ? 2 : 1)
					});
				}
				if (attrUnknown) blog('札詳細: 属性が分からない札が ' + attrUnknown + ' 件 (Excellent なしとして計算する)');
				if (allRead && reads.length) {
					let byPreview = reads.every(function (r) {
						return r.previews && r.previews[target - 1];
					});
					if (byPreview) {
						const inc0 = reads[0].previews[target - 1].increase;
						if (reads.every(function (r) {
							return r.previews[target - 1].increase === inc0;
						})) {
							// 増加幅が全札で完全に一致 (審査員の HP に対して
							// カンストしている等) では増加幅で優劣が付かない
							// ので、前の計算式 (基礎×バフ×倍率) に戻す
							byPreview = false;
						}
					}
					if (byPreview) {
						reads.forEach((r) => {
							r.score = r.previews[target - 1].increase;
							// フェス: 全観客/全審査員アピールの札は全審査員に同時に
							// 増加幅が入るので、在席中の全審査員の増加幅の合計で評価する
							if (config.gamemode === 1 && r.detail.effect &&
								/全(観客|審査員)/.test(r.detail.effect)) {
								let sum = 0;
								for (let j = 0; j < 3; j++) {
									if (r.previews[j] && this.judgePresent(j + 1)) {
										sum += r.previews[j].increase;
									}
								}
								r.score = sum;
							}
						});
					}
					// LA 判定: 増加幅でいずれかの審査員のゲージが満杯になる
					// 札 (思い出アピール含む) があれば LA とする。対象審査員は
					// スキル札と思い出を合わせた LA 可能な審査員のうち流行
					// 順位が最も高い者 (流行が読めていないときは全組が対象)。
					// 対象を思い出でも仕留められるなら思い出を必ず使い、
					// そうでなければその審査員を仕留める札の中から旧計算
					// (基礎×バフ×倍率×Excellent) が最大のものを打つ
					let laPick = null;
					const laPairs = [];
					const laJudges = [];
					for (const r of reads) {
						if (!r.previews) continue;
						for (let j = 1; j <= 3; j++) {
							const pvj = r.previews[j - 1];
							if (!pvj || pvj.preview < 99.9) continue;
							if (!this.judgePresent(j)) continue;
							const s = r.detail.base * (1 + r.detail.buff / 100) *
								r.detail.multiplier * (r.attr === j ? 2 : 1);
							laPairs.push({ r: r, judge: j, score: s });
							if (!laJudges.includes(j)) laJudges.push(j);
						}
					}
					if (laPairs.length || memFillable.length) {
						// フェス: 思い出で複数の審査員を同時に満杯にできるなら、
						// 同時 LA の行動評価 (伝説の一瞬 +1,000) が大きいので、
						// 流行 1位を札で仕留めるより思い出を優先する
						if (config.gamemode === 1 && memFillable.length >= 2) {
							const fesTarget = this.laTrendJudge(memFillable) || memFillable[0];
							if (await this.selectMemory()) {
								blog('LA(フェス同時): 審査員' + memFillable.join(',') +
									' を思い出アピールで同時に仕留める');
								await this.fireMemory(snap, fesTarget);
							}
						return;
						}
						const union = laJudges.slice();
						memFillable.forEach(function (j) {
							if (!union.includes(j)) union.push(j);
						});
						const trendJudge = this.laTrendJudge(union);
						if (trendJudge !== null && memFillable.includes(trendJudge)) {
							// 対象審査員は思い出でも仕留められる → 思い出を
							// 必ず使う (札詳細の読み後にハートを選び直す)
							if (await this.selectMemory()) {
								blog('LA: 審査員' + trendJudge + ' を思い出アピールで仕留める');
								await this.fireMemory(snap, trendJudge);
							}
							return;
						}
						const pool = trendJudge != null
							? laPairs.filter(function (p) { return p.judge === trendJudge; })
							: laPairs;
						for (const p of pool) {
							if (!laPick || p.score > laPick.score) laPick = p;
						}
					}
					if (laPick) {
						laPick.r.score = laPick.score;
						skill = laPick.r.e;
						laJudge = laPick.judge;
						this.cardReads = [laPick.r].concat(reads.filter(function (r) {
							return r !== laPick.r;
						}));
						blog('LA: 審査員' + laPick.judge + ' を ' +
							(laPick.r.detail.name || '?') + ' で仕留める (旧計算 ' +
							Math.round(laPick.score) + ')');
					} else {
						reads.sort((x, y) => (y.score - x.score) ||
							((y.attr === this.mode ? 1 : 0) - (x.attr === this.mode ? 1 : 0)) ||
							(x.attr - y.attr));
						skill = reads[0].e;
						this.cardReads = reads;
						if (byPreview) {
							const inc = function (r, j) {
								return r.previews && r.previews[j] ? r.previews[j].increase : '-';
							};
							blog('札詳細(増加幅): ' + reads.map(function (r) {
								return (r.detail.name || '?') + ' Vo' + inc(r, 0) +
									'/Da' + inc(r, 1) + '/Vi' + inc(r, 2);
							}).join(' | '));
						} else {
							blog('札詳細: ' + reads.map(function (r) {
								return (r.detail.name || '?') + ' ' + r.detail.multiplier + '倍/' +
									r.detail.base + (r.detail.buff ? '+' + r.detail.buff + '%' : '') +
									'=' + Math.round(r.score);
							}).join(' | '));
						}
					}
					// 読み終わった時点で最後の札が選択中。勝ち札が別なら打ち直す
					if (skill !== skills[skills.length - 1]) {
						await __scProbe.tap(bound2center(skill.bounds));
						await sleep(500);
					}
					tapped = true;
				}
			}
			if (!skill && memFillable.length && memPv) {
				// 札詳細が読めず札側の LA を判定できない。思い出で仕留め
				// られる審査員がいれば、思い出を優先して撃つ
				const mj = this.memoryLaJudge(memPv);
				if (mj !== null) {
					if (await this.selectMemory()) {
						blog('LA: 審査員' + mj + ' を思い出アピールで仕留める');
						await this.fireMemory(snap, mj);
					}
					return;
				}
			}
			if (!skill) {
				const st = (config.stats && config.stats.vo != null &&
					config.stats.da != null && config.stats.vi != null) ? config.stats : null;
				if (st && target !== null) {
					const statOf = { 1: st.vo, 2: st.da, 3: st.vi };
					const cands = [];
					skills.forEach((e) => {
						const a = attrOf(e);
						if (a === null) return;
						cands.push({ e: e, attr: a, score: 2 * statOf[a] * (a === target ? 2 : 1) });
					});
					cands.sort((x, y) => (y.score - x.score) ||
						((y.attr === this.mode ? 1 : 0) - (x.attr === this.mode ? 1 : 0)) ||
						(x.attr - y.attr));
					if (cands.length) skill = cands[0].e;
				}
			}
			if (!skill) {
				skill = skills.find(e => texOf(e) === "active_skills/icon/1000" + this.mode + ".png")
					|| skills.find(e => texOf(e) === "active_skills/icon/10001.png")
					|| skills.find(e => texOf(e) === "active_skills/icon/10002.png")
					|| skills.find(e => texOf(e) === "active_skills/icon/10003.png");
			}
			if (!skill) {
				// 打てる札が決まらない (フェスで属性不明アイコンしか
				// 無い等)。例外でターンを壊さず、見送りとして記録する
				this.lastfail = Date.now();
				blog('打てる札が決まらないため、このターンは見送る');
				return;
			}
			if (!tapped) {
				await __scProbe.tap(bound2center(skill.bounds))
				await sleep(500)
			}
			// 対策: 札タップが正常に処理されないことがあり、そのまま審査員を
			// 叩くと未選択扱いで審査員詳細 (興味値) ダイアログが出てしまう。
			// 選択後 UI (スキル詳細 / ターゲット矢印) が出ている時だけ
			// 審査員を叩く。出ていなければ詳細を閉じて札を1回打ち直し、
			// それでも出なければこのターンは見送る (lastfail で間隔を空ける)。
			if (!await this.waitSelected()) {
				await this.closeJudgeDetail();
				await __scProbe.tap(bound2center(skill.bounds))
				await sleep(500)
				if (!await this.waitSelected()) {
					await this.closeJudgeDetail();
					this.lastfail = Date.now();
					blog('スキル選択が確認できないため、このターンは見送る');
					return;
				}
			}
			await this.tapJudge(snap, laJudge || undefined)
			await sleep(700);
			await this.timingGauge();
			await sleep(3000);
		}
		/**
		 * スキル詳細 (タップ後に開く skill_detail_base のパネル) を読む。
		 * 詳細ルート配下のテキストから、名前 / 効果文の倍率 (「Dance2.6倍
		 * アピール」) / ステータス行 (「180」「50 + 10%」= 使用者の基礎
		 * 能力値とバフ合計%) を取り出す。読めなければ null。
		 * @param {ScSnapshot} snap
		 * @returns {{name: string|null, multiplier: number, base: number, buff: number, effect: string|null, attr: number|null}|null}
		 */
		parseCardDetail(snap) {
			const base = (snap.images || []).find(function (e) {
				return e.file === 'skill_detail_base.png';
			});
			if (!base || !base.path) return null;
			const root = base.path.split('/').slice(0, -2).join('/');
			let name = null, mult = null, baseVal = null, buff = 0, effect = null;
			(snap.texts || []).forEach(function (t) {
				if (typeof t.path !== 'string' || t.path.indexOf(root + '/') !== 0 ||
					typeof t.text !== 'string') return;
				const mm = t.text.match(/(\d+(?:\.\d+)?)倍/);
				if (mm) { mult = parseFloat(mm[1]); if (effect === null) effect = t.text; return; }
				const sm = t.text.trim().match(/^(\d+)(?:\s*([+-])\s*(\d+)%)?$/);
				if (sm) {
					baseVal = parseInt(sm[1], 10);
					buff = sm[3] ? (sm[2] === '-' ? -1 : 1) * parseInt(sm[3], 10) : 0;
					return;
				}
				if (name === null) name = t.text;
			});
			let attr = null;
			(snap.images || []).forEach(function (im) {
				if (typeof im.path !== 'string' || im.path.indexOf(root + '/') !== 0) return;
				const am = /skillcard_icon_status_(vocal|dance|visual)\.png/.exec(im.file || '');
				if (am) attr = { vocal: 1, dance: 2, visual: 3 }[am[1]];
			});
			if (mult === null || baseVal === null) return null;
			return { name: name, multiplier: mult, base: baseVal, buff: buff, effect: effect, attr: attr };
		}
		/**
		 * 手札の札 (skillIcon ノード) をタップして詳細を読む。
		 * @param {ScTreeNode} iconNode skill() が集めた skillIcon ノード
		 */
		async readCardDetail(iconNode) {
			const pt = bound2center(iconNode.bounds);
			for (let attempt = 0; attempt < 2; attempt++) {
				await __scProbe.tap(pt);
				console.log("A");
				if (!await this.waitCardSelected()) continue;
				const snap = snapNow();
				const d = snap ? this.parseCardDetail(snap) : null;
				if (d) return d;
			}
			return null;
		}
		/**
		 * 審査員ゲージの現在幅とプレビュー幅を読む。ゲージ (interestingGauge)
		 * の子は interesting_gauge.png のレイヤーで、各レイヤーは子にマスクを
		 * 持ち、マスクの bounds.width が実際の充填幅 (ゲージ全幅 100 に対する
		 * px = 興味値の最大値に対する %) になる。現在レイヤーは alpha 1、
		 * スキル選択中だけ出るプレビューレイヤーは alpha 0.49 で、その幅は
		 * 「このスキルでアピールした後の合計幅」を表す。
		 * @param {ScSnapshotWithTree} snap
		 * @returns {({cur: number, preview: number, increase: number}|null)[]|null}
		 *   審査員順の配列 (increase = preview - cur)。プレビューが出ている
		 *   審査員が1人もいなければ null
		 */
		gaugePreviews(snap) {
			if (!snap || !snap.tree) return null;
			const out = [];
			let found = false;
			for (let ji = 0; ji < 3; ji++) {
				const g = treePath(snap.tree, pathOf(currentPaths().judgeGauge, ji));
				let entry = null;
				if (g && g.children) {
					let cur = null, pre = null;
					g.children.forEach(function (layer) {
						if (!layer || !layer.texture || !layer.children || !layer.children[0]) return;
						if ((layer.texture.textureCacheIds || [])[0] !== 'interesting_gauge.png') return;
						const w = layer.children[0].bounds && layer.children[0].bounds.width;
						if (typeof w !== 'number') return;
						if (layer.alpha != null && layer.alpha < 1) pre = w; else cur = w;
					});
					if (cur !== null && pre !== null) {
						entry = { cur: cur, preview: pre, increase: Math.round((pre - cur) * 100) / 100 };
						found = true;
					}
				}
				out.push(entry);
			}
			return found ? out : null;
		}
		/**
		 * フェス専用の思い出アピール発動判定。思い出の選択画面にも
		 * プレビューは出る (実機 fixture で増加幅が全て 0 だったのは
		 * 思い出ゲージが溜まっていなかったためで、プレビュー自体は
		 * ある)。ただしフェスでは思い出を「仕留め」以外でも撃つ価値
		 * があるため、専用ルールで撃つ: 思い出ゲージが 100% のとき、
		 * いずれかの審査員のゲージが 50% 以上か、残り 2 ターン以内
		 * なら撃つ (全審査員へのアピールポイントと行動評価 +500 を
		 * 取り切る)。対象はゲージが最も進んでいる審査員
		 * (満杯に最も近く、その審査員のアピール特別ボーナスも得る)。
		 * @returns {number|null} 対象の審査員番号。撃たないなら null
		 */
		fesMemoryTarget() {
			if (config.gamemode !== 1 || !this.fesInfo) return null;
			if (this.fesInfo.memoryPct == null || this.fesInfo.memoryPct < 100) return null;
			let best = null, bestCur = -1;
			for (let j = 1; j <= 3; j++) {
				if (!this.judgePresent(j)) continue;
				const cur = this.state.judge[j].interesting;
				if (typeof cur === 'number' && cur > bestCur) { bestCur = cur; best = j; }
			}
			if (best === null) return null;
			const remain = (this.fesInfo.turn != null && this.fesInfo.turnLimit != null)
				? this.fesInfo.turnLimit - this.fesInfo.turn + 1 : null;
			return (bestCur >= 50 || (remain !== null && remain <= 2)) ? best : null;
		}
		/**
		 * フェスのコンサート画面から、ターン (現在 / 上限)、思い出ゲージ
		 * (%)、審査員ごとの獲得スター倍率、ユニット一覧 (スター数と
		 * メンタル) を読む。ターン表示は turn_number_<d>.png の数字画像
		 * (親ごとに現在値と上限値)、思い出ゲージは
		 * memory_appeal_gauge_value_<d>.png の数字画像で出ている。
		 * 読めない項目は null のまま返す。
		 * @param {ScSnapshot} snap
		 * @returns {ScBattleFesInfo|null}
		 */
		fesInfoFromSnap(snap) {
			if (!snap) return null;
			const info = {
				turn: null, turnLimit: null, memoryPct: null,
				starMult: [1, 1, 1], units: [], myStars: null, myMental: null,
			};
			const images = snap.images || [];
			const texts = snap.texts || [];
			// ターン: 数字画像を親パスでまとめ、x 順に並べて数値化する。
			// 現在ターン <= 上限ターンなので min が現在、max が上限
			const groups = {};
			images.forEach(function (e) {
				const m = /^turn_number_(\d)\.png$/.exec(e.file || '');
				if (!m || typeof e.path !== 'string') return;
				const parent = e.path.replace(/\/[^/]+$/, '');
				(groups[parent] = groups[parent] || []).push({
					d: m[1], x: e.center ? e.center.x : 0,
				});
			});
			const nums = Object.keys(groups).map(function (k) {
				return parseInt(groups[k]
					.sort(function (a, b) { return a.x - b.x; })
					.map(function (g) { return g.d; }).join(''), 10);
			}).filter(function (n) { return !isNaN(n); });
			if (nums.length >= 2) {
				info.turn = Math.min.apply(null, nums);
				info.turnLimit = Math.max.apply(null, nums);
			} else if (nums.length === 1) {
				info.turn = nums[0];
			}
			// 思い出ゲージ (%): 数字画像を x 順に並べる
			const digits = images.filter(function (e) {
				return /^memory_appeal_gauge_value_\d\.png$/.test(e.file || '');
			}).sort(function (a, b) {
				return (a.center ? a.center.x : 0) - (b.center ? b.center.x : 0);
			}).map(function (e) {
				return /value_(\d)\.png$/.exec(e.file)[1];
			});
			if (digits.length) info.memoryPct = parseInt(digits.join(''), 10);
			// 獲得スター倍率: 審査員サブツリーの「★N倍」テキスト
			// (表示が無い審査員は 1 倍)
			for (let ji = 0; ji < 3; ji++) {
				const root = pathOf(currentPaths().judge, ji);
				const star = texts.find(function (t) {
					return typeof t.path === 'string' &&
						t.path.indexOf(root + '/') >= 0 &&
						/^★\d/.test(t.text || '');
				});
				if (star) {
					const sm = /★(\d+(?:\.\d+)?)倍/.exec(star.text);
					if (sm) info.starMult[ji] = parseFloat(sm[1]);
				}
			}
			// ユニット一覧: 右パネルの行 (メンタル「N/M」を持つ行) を
			// 名前の y 順に並べる。自ユニットは常に最後の行
			const panel = {};
			texts.forEach(function (t) {
				if (typeof t.path !== 'string' || typeof t.text !== 'string') return;
				const pm = /^(.*\/0\/0\/6\/0\/\d+)\//.exec(t.path);
				if (!pm) return;
				(panel[pm[1]] = panel[pm[1]] || []).push(t);
			});
			const icons = images.filter(function (e) {
				return e.file === 'concert_star_icon.png';
			});
			Object.keys(panel).forEach(function (k) {
				const rows = panel[k];
				let mental = null, name = null, nameY = 0;
				rows.forEach(function (t) {
					const mm = /^(\d+)\/(\d+)$/.exec(t.text);
					if (mm) {
						mental = { cur: parseInt(mm[1], 10), max: parseInt(mm[2], 10) };
						return;
					}
					if (!/^\d+$/.test(t.text) && !/%$/.test(t.text) &&
						t.text.indexOf('★') !== 0) {
						name = t.text;
						nameY = t.center ? t.center.y : 0;
					}
				});
				if (!mental || !name) return;
				// スター数: 星アイコンとほぼ同じ高さで右隣にある数値テキスト
				let stars = null;
				icons.forEach(function (ic) {
					if (!ic.center) return;
					if (Math.abs(ic.center.y - nameY) > 40) return;
					rows.forEach(function (t) {
						if (!/^\d+$/.test(t.text) || !t.center) return;
						if (Math.abs(t.center.y - ic.center.y) <= 8 &&
							t.center.x > ic.center.x &&
							t.center.x - ic.center.x <= 60) {
							stars = parseInt(t.text, 10);
						}
					});
				});
				info.units.push({ name: name, stars: stars, mental: mental, _y: nameY });
			});
			info.units.sort(function (a, b) { return a._y - b._y; });
			info.units.forEach(function (u) { delete u._y; });
			if (info.units.length) {
				const mine = info.units[info.units.length - 1];
				info.myStars = mine.stars;
				info.myMental = mine.mental;
			}
			return info;
		}
		/**
		 * フェスの審査員詳細ダイアログから、フェス固有の情報を読む:
		 * リアクション (口撃) の説明、審査員別行動評価の条件、
		 * アピール特別ボーナス (この審査員を対象に選ぶと得られる)、
		 * 審査員満足ボーナス。ボーナス値はラベルの直前のテキストに
		 * 出ている (実機スナップショットで確認)。
		 * @param {ScSnapshot} snap
		 * @returns {ScBattleFesJudgeDetail|null}
		 */
		parseFesJudgeDetail(snap) {
			const texts = (snap.texts || []).filter(function (t) {
				return typeof t.text === 'string';
			});
			const find = function (re) {
				const t = texts.find(function (x) { return re.test(x.text); });
				return t ? t.text : null;
			};
			const valueBefore = function (label) {
				let idx = -1;
				texts.forEach(function (t, i) { if (t.text === label) idx = i; });
				if (idx < 0) return null;
				for (let i = idx - 1; i >= 0 && i >= idx - 4; i--) {
					if (/UP\[|回復|ゲージ|CUT/.test(texts[i].text)) return texts[i].text;
				}
				return null;
			};
			const out = {
				reaction: find(/一定間隔で|メンタルに.*ダメージ/),
				evalRule: find(/高評価/),
				appealBonus: valueBefore('アピール特別ボーナス'),
				satisfactionBonus: valueBefore('審査員満足ボーナス'),
			};
			return (out.reaction || out.evalRule || out.appealBonus ||
				out.satisfactionBonus) ? out : null;
		}
		/**
		 * 審査員詳細ダイアログ (/0/0/11/1) から、タイトル (「Dance審査員」)
		 * と興味値テキスト (「0 / 40,000」= 現在 / 最大) を読む。
		 * @param {ScSnapshot} snap
		 * @returns {{cur: number, max: number, attr: number|null}|null}
		 */
		parseJudgeDetail(snap) {
			const texts = snap.texts || [];
			let attr = null;
			texts.forEach(function (t) {
				const tm = typeof t.text === 'string' &&
					t.text.match(/^(Vocal|Dance|Visual)審査員$/);
				if (tm) attr = { Vocal: 1, Dance: 2, Visual: 3 }[tm[1]];
			});
			const readVal = function (txt) {
				const m = typeof txt === 'string' &&
					txt.match(/([\d,]+)\s*\/\s*([\d,]+)/);
				if (!m) return null;
				return {
					cur: parseInt(m[1].replace(/,/g, ''), 10),
					max: parseInt(m[2].replace(/,/g, ''), 10),
				};
			};
			let val = null;
			// 実値は「興味値」ラベルの兄弟 (同じ親の並び) にある。画面全体から
			// 最初の「N/M」を拾うと、ライバルの体力「300/300」やメンタル
			// 「153/153」を誤読してしまう (実際に起きたバグ) ので、まず
			// ラベルの親配下だけを探す。
			let label = null;
			texts.forEach(function (t) {
				if (t.text === '興味値' && typeof t.path === 'string') label = t;
			});
			if (label) {
				const parent = label.path.replace(/\/[^/]+$/, '');
				const sibs = texts.filter(function (t) {
					return t !== label && typeof t.path === 'string' &&
						t.path.replace(/\/[^/]+$/, '') === parent;
				});
				for (let i = 0; i < sibs.length && !val; i++) val = readVal(sibs[i].text);
			}
			if (!val) {
				// フォールバック: スペース区切りの「現在 / 最大」形式だけ拾う
				// (「300/300」のような詰めた形式は対象外)
				for (let j = 0; j < texts.length && !val; j++) {
					const m2 = typeof texts[j].text === 'string' &&
						texts[j].text.match(/([\d,]+)\s+\/\s+([\d,]+)/);
					if (m2) {
						val = {
							cur: parseInt(m2[1].replace(/,/g, ''), 10),
							max: parseInt(m2[2].replace(/,/g, ''), 10),
						};
					}
				}
			}
			if (!val || val.max <= 0 || val.cur > val.max) return null;
			return { cur: val.cur, max: val.max, attr: attr };
		}
		/**
		 * 在席中の審査員を1人ずつ (札未選択の状態で) タップし、詳細
		 * ダイアログから興味値の実数を読む。start 時に1回だけ呼ぶ。
		 * ダイアログは closeJudgeDetail で必ず閉じる。読めなかった
		 * 審査員は null (ゲージ幅プロキシで従来どおり判断する)。
		 * @returns {Promise<Array<{cur: number, max: number, attr: number|null}|null>|null>}
		 */
		async readJudgeInterests() {
			if (S.judgeBusy) return this.judgeInfo;
			S.judgeBusy = true;
			try {
				const p = probe();
				if (!p) return null;
				const infos = [null, null, null];
				const fesInfos = [null, null, null];
				// 導入演出が終わってスキルレイヤーが出るまで待つ。演出中の
				// 審査員タップは無視され、詳細が読めないことがある (フェスの
				// コンサート開始直後に先頭の審査員だけ読めなかった実例あり)
				for (let w = 0; w < 15 && S.running; w++) {
					const s0 = snapNow();
					let layer0 = null;
					try { layer0 = s0 && s0.tree ? treePath(s0.tree, currentPaths().skillLayer) : null; } catch (e) { layer0 = null; }
					if (layer0 && layer0.visible) break;
					await sleep(200);
				}
				for (let i = 0; i < 3; i++) {
					if (!S.running) break;
					const snap = snapNow();
					if (!snap || !snap.tree) break;
					// 遷移中はツリーの形が変わり path が辿れないことがある。
					// その審査員は読めなかったものとして読み飛ばす
					let gauge = null, judgeNode = null;
					try {
						gauge = treePath(snap.tree, pathOf(currentPaths().judgeGauge, i));
						judgeNode = treePath(snap.tree, pathOf(currentPaths().judge, i));
					} catch (e) { continue; }
					if (!gauge || !gauge.bounds || gauge.bounds.x <= 0) continue;
					if (!judgeNode || !judgeNode.bounds) continue;
					// フェスでは審査員本体タップで詳細が開かず、右上の
					// 通知アイコン (icon_notice_white.png) が詳細ボタン
					// (実機で確認)。アイコンがあればそちらを叩く
					let tapNode = judgeNode;
					if (config.gamemode === 1) {
						try {
							const iconNode = treePath(snap.tree,
								pathOf(currentPaths().judge, i) + '/10');
							if (iconNode && iconNode.bounds) tapNode = iconNode;
						} catch (e) { /* アイコンが無ければ本体を叩く */ }
					}
					let dlg = null;
					// 導入演出中はタップが無視されることがあるため、ダイアログが
					// 開かなければ1回だけ叩き直す
					for (let attempt = 0; attempt < 2 && !dlg; attempt++) {
						await p.tap(bound2center(tapNode.bounds));
						for (let k = 0; k < 6; k++) {
							await sleep(200);
							const s2 = snapNow();
							if (s2 && (s2.texts || []).some(function (t) {
								return t.text === '興味値';
							})) { dlg = s2; break; }
						}
					}
					if (dlg) {
						const info = this.parseJudgeDetail(dlg);
						if (info) infos[i] = info;
						if (info && config.gamemode === 1) {
							const fd = this.parseFesJudgeDetail(dlg);
							if (fd) fesInfos[i] = fd;
						}
					}
					await this.closeJudgeDetail();
				}
				this.judgeInfo = infos;
				if (config.gamemode === 1) {
					this.fesJudge = fesInfos;
					blog('フェス審査員ボーナス: ' + fesInfos.map(function (f, ix) {
						return (ix + 1) + ':' + (f && f.appealBonus ? f.appealBonus : '?');
					}).join(' / '));
				}
				blog('審査員詳細: ' + infos.map(function (g, ix) {
					return (ix + 1) + ':' + (g ? g.cur + '/' + g.max : '?');
				}).join(' '));
				return infos;
			} catch (e) {
				blog('審査員詳細の取得で例外: ' + ((e && e.message) || e));
				return null;
			} finally {
				S.judgeBusy = false;
			}
		}
		/**
		 * スキル選択 (tap後) の UI が出ているか。札タップが正常に処理
		 * されると、スキル詳細 (skill_detail_base.png) か審査員への
		 * ターゲット矢印 (judge_target_arrow*.png) が表示される。
		 * @param {ScSnapshot} snap
		 */
		selectionShown(snap) {
			return (snap.images || []).some(function (e) {
				return e.file === 'skill_detail_base.png' ||
					e.file.indexOf('judge_target_arrow') === 0;
			});
		}
		/**
		 * 札タップ後に選択 UI が出るまで少し待つ (出なければ false)。
		 * @returns {Promise<boolean>}
		 */
		async waitSelected() {
			for (let i = 0; i < 6; i++) {
				const snap = snapNow();
				if (snap && this.selectionShown(snap)) return true;
				await sleep(150);
			}
			return false;
		}
		/**
		 * 札タップ後にスキル詳細 (skill_detail_base.png) 自体が出るまで
		 * 待つ (出なければ false)。汎用の waitSelected はターゲット矢印や
		 * 前の札の詳細パネルが残っているだけでも通ってしまい、タップが
		 * 効いていないのに前の札の詳細とプレビューを読み続けて壊れる
		 * (増加幅が負になる等) ため、詳細読みではこちらで確認する。
		 * @returns {Promise<boolean>}
		 */
		async waitCardSelected() {
			for (let i = 0; i < 6; i++) {
				const snap = snapNow();
				if (snap && (snap.images || []).some(function (e) {
					return e.file === 'skill_detail_base.png';
				})) return true;
				await sleep(1000);
			}
			return false;
		}
		/**
		 * 審査員詳細 (興味値) ダイアログが出ていたら閉じる。スキル未選択の
		 * まま審査員を叩くと、このダイアログが出て進行が止まる。
		 * @returns {Promise<boolean>} 閉じたら true
		 */
		async closeJudgeDetail() {
			const snap = snapNow();
			if (!snap) return false;
			const open = (snap.texts || []).some(function (t) {
				return t.text === '興味値';
			});
			if (!open) return false;
			const btn = (snap.buttons || []).find(function (b) {
				return (b.texture || '').indexOf('close_button.png') === 0;
			});
			const img = (snap.images || []).find(function (e) {
				return e.file === 'close_button.png';
			});
			const pt = btn ? btn.center : (img ? img.center : null);
			if (!pt) return false;
			await __scProbe.tap(pt);
			await sleep(300);
			return true;
		}
		/**
		 * 思い出の詳細パネルが出るまで待つ。札選択中の詳細パネルが
		 * 残っていると waitSelected (汎用の選択 UI 判定) が即座に
		 * 通ってしまい、選択が切り替わる前に審査員を叩いて詳細
		 * ダイアログを開いてしまう事故があった (フェス実機) ため、
		 * 思い出の詳細テキスト「思い出アピール」を直接確認する。
		 * テキストが無いスナップ (モック等) では従来判定に倒す。
		 * @returns {Promise<boolean>}
		 */
		async waitMemorySelected() {
			for (let i = 0; i < 8; i++) {
				const snap = snapNow();
				if (snap) {
					const texts = snap.texts || [];
					if (texts.some(function (t) {
						return typeof t.text === 'string' &&
							t.text.indexOf('思い出アピール') >= 0;
					})) return true;
					if (!texts.length && this.selectionShown(snap)) return true;
				}
				await sleep(150);
			}
			return false;
		}
		/**
		 * 思い出アピール (ハート) を選択し、選択後 UI が出ていることを
		 * 確認する。スキル札と同じ対策: ハートのタップが処理されず
		 * 未選択のまま審査員を叩くと審査員詳細 (興味値) ダイアログが
		 * 出てしまう。確認できなければ詳細を閉じて1回打ち直し、それでも
		 * 確認できなければ見送る (lastfail で間隔を空ける)。
		 * @returns {Promise<boolean>} 選択できたら true
		 */
		async selectMemory() {
			await __scProbe.run([{ tapImage: "icon_heart_100.png" }])
			if (!await this.waitMemorySelected()) {
				await this.closeJudgeDetail();
				await __scProbe.run([{ tapImage: "icon_heart_100.png" }])
				if (!await this.waitMemorySelected()) {
					await this.closeJudgeDetail();
					this.lastfail = Date.now();
					blog('思い出アピールの選択が確認できないため、見送る');
					return false;
				}
			}
			return true;
		}
		/**
		 * 思い出を選択して増加幅 (プレビュー) だけを読み、撃たずに返す。
		 * 'la' の統合 LA 判定 (スキル札との合算) のための先行読み。
		 * @returns {Promise<({cur: number, preview: number, increase: number}|null)[]|null|undefined>}
		 *   gaugePreviews の戻り。選択確認に失敗したら undefined
		 */
		async peekMemoryLa() {
			if (!await this.selectMemory()) return undefined;
			return this.gaugePreviews(snapNow());
		}
		/**
		 * 思い出アピールを発動する (ハートが選択済みの前提)。対象審査員を
		 * 叩いてルーレットへ進み、閉じタップまで行う。
		 * @param {ScSnapshotWithTree} snap
		 * @param {number} [laTarget] 審査員番号 1〜3。省略時はプラン対象
		 */
		async fireMemory(snap, laTarget) {
			await this.tapJudge(snap, laTarget || undefined)
			await sleep(500);
			// 選択が外れたまま審査員を叩くと詳細ダイアログが開いて
			// 止まる。開いていたら閉じて選び直し、1回だけ叩き直す
			const dlgSnap = snapNow();
			if (dlgSnap && (dlgSnap.texts || []).some(function (t) {
				return t.text === '興味値';
			})) {
				blog('思い出発動時に審査員詳細が開いたため、選び直す');
				await this.closeJudgeDetail();
				if (await this.selectMemory()) {
					await this.tapJudge(snapNow() || snap, laTarget || undefined);
					await sleep(500);
				}
			}
			await this.memoryRoulette()
			await sleep(2000);
			await __scProbe.tap({ x: 100, y: 100 });
			await sleep(3000);
		}
		/**
		 * 思い出アピールを撃つ。'now' では即撃ち。'la' (デフォルト) では
		 * ハートを選択して増加幅 (プレビュー) を読み、ゲージが満杯になる
		 * 審査員がいる時だけその審査員を狙って撃つ。いなければ撃たずに
		 * false を返し、呼び出し側が通常スキルに切り替える (思い出ゲージ
		 * は消費されない)。run1turn の 'la' は peekMemoryLa + skill の
		 * 統合判定を使うため、こちらは主に 'now' 用。
		 * @param {ScSnapshotWithTree} snap
		 * @returns {Promise<boolean>} 撃ったら true、温存したら false
		 */
		async mskill(snap) {
			if (!await this.selectMemory()) return true;
			let laTarget = null;
			if (config.memory !== 'now') {
				const pv = this.gaugePreviews(snapNow());
				laTarget = pv ? this.memoryLaJudge(pv) : null;
				if (laTarget === null) {
					blog('思い出は温存 (増加幅でゲージ満杯になる審査員なし)');
					return false;
				}
				blog('LA 狙い: 審査員' + laTarget + ' (増加幅でゲージ満杯)');
			}
			await this.fireMemory(snap, laTarget || undefined);
			return true;
		}
		/**
		 * 使用中のキャラとデッキを、一時停止 > スキルタブから取得する。
		 * オーディション / フェス共通。start から1回だけ呼ばれる。
		 * フェスではヘッダーの Vo/Da/Vi は P 本人でなくユニット合計で、
		 * config.stats 未設定時のみその合計で補完する (札同士の比較用)。
		 * 取得中は S.deckBusy が立ち、メインループは tick しない。
		 * 失敗しても null のままバトルは続行する。
		 * 1回失敗したら少し待って再試行する (計2回)。1回目でダイアログの
		 * タブがスキルに切り替わっていれば、2回目は見出しが即読める。
		 * @returns {Promise<object|null>} this.deckInfo
		 */
		async fetchDeck() {
			for (let i = 0; i < 2; i++) {
				if (i > 0) await sleep(500); // ダイアログの閉じ終わりを待つ
				const got = await this.fetchDeckAttempt(i === 1);
				if (got) return got;
			}
			return null;
		}

		/**
		 * fetchDeck の1試行分。last が false の間は失敗ログを「再試行する」
		 * として出し、最終試行でのみ失敗として記録する。
		 * @param {boolean} last
		 * @returns {Promise<object|null>} this.deckInfo
		 */
		async fetchDeckAttempt(last) {
			const p = probe();
			if (!p) return null;
			const snap = snapNow();
			if (!snap) return null;
			const pauseBtn = (snap.buttons || []).find(function (b) {
				return b.name === 'pauseButton';
			});
			if (!pauseBtn) return null; // バトル画面でない等。中止して通常動作
			S.deckBusy = true;
			try {
				// pauseButton が見えても、押せるようになるまで少し待つ。
				// 表示直後のタップは空振りしてダイアログが開かず、取得が
				// 失敗する (pollMs 700 では毎回失敗し 1000 では動いた件)。
				await sleep(500);
				await p.tap(pauseBtn.center);
				let info = null;
				for (let i = 0; i < 12 && S.running; i++) {
					await sleep(300);
					const dlg = snapNow();
					if (!dlg) continue;
					const resume = (dlg.buttons || []).find(function (b) {
						return b.name === 'resumeButton';
					});
					if (!resume) continue;
					if (!hasDeckHeaders(dlg)) {
						const tab = (dlg.buttons || []).find(function (b) {
							return (b.name || '').indexOf('tabSkill') === 0 ||
								(b.texture || '').indexOf('skill_tab_button') >= 0;
						});
						if (tab) { await p.tap(tab.center); continue; }
						continue;
					}
					const prefix = resume.path
						? resume.path.replace(/\/[^/]+$/, '') : null;
					info = parseDeck(dlg, prefix);
					break;
				}
				if (info && info.skills.length) {
					this.deckInfo = info;
					if (!config.stats && info.stats) config.stats = info.stats;
					blog('デッキ取得: スキル ' + info.skills.length + ' 枚' +
						(info.stats ? ' / ' +
							(config.gamemode === 1 ? 'ユニット合計' : 'P ステ') +
							' Vo' + info.stats.vo +
							' Da' + info.stats.da + ' Vi' + info.stats.vi : ''));
				} else {
					blog(last ? 'デッキ取得に失敗 (スキルタブが読めない)'
						: 'デッキ取得に失敗 (スキルタブが読めない)、再試行する');
				}
				// ダイアログは必ず閉じてから戻る
				if (S.running) {
					const cur = snapNow();
					const rb = cur && (cur.buttons || []).find(function (b) {
						return b.name === 'resumeButton';
					});
					if (rb) await p.tap(rb.center);
				}
				return this.deckInfo;
			} catch (e) {
				blog('デッキ取得で例外: ' + ((e && e.message) || e));
				return null;
			} finally {
				S.deckBusy = false;
			}
		}
		timingGauge() {
			return new Promise((resolve, reject) => {
				const cb = () => {
					try {
						const snap = __scProbe.snapshotWithTree()
						const gaugePos = snap.images.find(e => e.file === "timing_gauge_slider.png").center.x
						const perfect = treePath(snap.tree, snap.images.find(e => e.file === "gauge_perfect.png").path).children[0].bounds

						if ((((perfect.x + perfect.width) - gaugePos) < 15) && (((perfect.x + perfect.width) - gaugePos) > 0)) {
							__scProbe.tap({ x: 100, y: 100 });
							resolve();
						} else {
							requestAnimationFrame(cb);
						}
					} catch (_) {
						resolve();
					}
				}
				requestAnimationFrame(cb);
			})
		}
		/**
		 * 思い出アピール ルーレットの目押し。timingGauge と同じ形。
		 * 画面中央 (選択フレームの中心) に good パネルが来た瞬間に
		 * 中央を1回タップする。ルーレットが出ていない / 終わった
		 * 場合はタップせずに終わる。
		 * @returns {Promise<boolean>} タップしたら true
		 */
		memoryRoulette() {
			return new Promise((resolve) => {
				const cb = () => {
					try {
						const snap = __scProbe.snapshot()
						const panels = snap.images.filter(e => e.file.includes("memory_roulette_"))
						if (panels.length === 0) {
							resolve(false);
							return;
						}
						const cx = snap.coordinate.logical.width / 2
						const cy = snap.coordinate.logical.height / 2
						const center = panels.find(e =>
							e.bounds.x <= cx && cx < e.bounds.x + e.bounds.width &&
							e.bounds.y <= cy && cy < e.bounds.y + e.bounds.height)
						if (center && center.file.includes("memory_roulette_good")) {
							__scProbe.tap({ x: cx, y: cy });
							resolve(true);
						} else {
							requestAnimationFrame(cb);
						}
					} catch (_) {
						resolve(false);
					}
				}
				requestAnimationFrame(cb);
			})
		}
	}
	const battleUtil = new BattleUtil();
	window.__battleUtil = battleUtil;

	function probe() {
		const p = window.__scProbe;
		return (p && typeof p.snapshot === 'function' &&
			typeof p.tap === 'function') ? p : null;
	}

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
	/**
	 * 
	 * @param {ScSnapshotWithTree} snap 
	 */
	async function tick(snap) {
		await battleUtil.run1turn(snap);
	}

	// メインループ: 「pollMs 待つ → tick() を最後まで待つ」を while で
	// 繰り返す直列実行。tick() は run1turn の完了まで待つ Promise なので、
	// ターン処理が長引いても次の tick が重なることはない
	// (旧 setInterval + busy 方式の置き換え)。
	// デッキ/審査員詳細の取得中は tick を飛ばし、待つだけにする。
	async function loop(gen) {
		while (S.running && gen === S.loopGen) {
			await sleep(config.pollMs);
			if (!S.running || gen !== S.loopGen) break;
			if (S.deckBusy || S.judgeBusy) continue;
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
					hluiPublish(false);
				}
			} catch (e) {
				blog('tick エラー: ' + (e && e.message ? e.message : e));
			}
			renderBadge();
		}
	}

	// ------------------------------------------------------------ HLUI 連携
	// __scHLUI がある時だけ: start で sc-battle タブを開き、5 tick おきに
	// 現在の状態を writeUi で出す。無い環境では何もしない。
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
			hluiTab = h.Tab('sc-battle');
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
			const bs = battleUtil.state || {};
			const lines = [
				{ text: 'sc-battle', tag: 'h2' },
				{ text: '状態: ' + (S.running ? '実行中' : '停止') + ' / ticks: ' + S.ticks + ' / turn: ' + (bs.turn != null ? bs.turn : '?'), tag: 'p', id: 'battle-status' },
				{ text: 'gamemode: ' + config.gamemode + ' / mode: ' + config.mode + ' / plan: ' + config.plan + ' / trend: ' + ((config.trend || []).join(',') || '未取得'), tag: 'p', id: 'battle-config' },
			];
			if (bs.judge) {
				lines.push({ text: '審査員ゲージ: ' + [1, 2, 3].map(function (j) { const g = bs.judge[j]; return j + ':' + (g ? Math.round(g.interesting) : '-'); }).join(' / '), tag: 'p', id: 'battle-judges' });
			}
			if (config.gamemode === 1 && battleUtil.fesInfo) {
				const fi = battleUtil.fesInfo;
				lines.push({ text: 'フェス: TURN ' + (fi.turn != null ? fi.turn : '?') + '/' + (fi.turnLimit != null ? fi.turnLimit : '?') + ' / 自分★' + (fi.myStars != null ? fi.myStars : '?') + ' / 思い出 ' + (fi.memoryPct != null ? fi.memoryPct : '?') + '%', tag: 'p', id: 'battle-fes' });
			}
			const last = S.log.length ? S.log[S.log.length - 1] : null;
			lines.push({ text: '最新ログ: ' + (last ? last.at + ' ' + last.msg : 'なし'), tag: 'p', id: 'battle-log' });
			hluiTab.writeUi(lines, 'state');
			// log セクションが長くなりすぎたら直近 100 件に切り詰める
			const logNode = (hluiTab.content || []).filter(function (n) { return n && n.id === 'log' && Array.isArray(n.section); })[0];
			if (logNode && logNode.section.length > 100) hluiTab.writeUi(logNode.section.slice(-100), 'log');
		} catch (e) { /* noop */ }
	}

	// ------------------------------------------------------------ 開始 / 停止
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
		S.stopReason = null;
		S.loopGen++;
		loop(S.loopGen);
		hluiInit();
		blog('開始');
		// 使用中キャラとデッキを1回だけ取得する (オーディション / フェス共通)
		battleUtil.deckInfo = null;
		battleUtil.judgeInfo = null;
		battleUtil.fesInfo = null;
		battleUtil.fesJudge = null;
		// 流行順はバトル画面のスナップショットから読む (フェスでも有効)
		battleUtil.readTrend();
		let initDone = Promise.resolve();
		initDone = battleUtil.fetchDeck();
		// 審査員の興味値 (実数) を1回だけ取得する (デッキ取得の後)
		if (config.judgeDetail) {
			initDone.then(function () { battleUtil.readJudgeInterests(); });
		}
		renderBadge();
		return status();
	}
	function stop(reason) {
		if (!S.running) return status();
		S.running = false;
		S.loopGen++; // 実行中のループを終了させる
		battleUtil.deckInfo = null; // デッキ取得結果は stop でクリアする
		battleUtil.judgeInfo = null; // 審査員詳細も stop でクリアする
		battleUtil.fesInfo = null;
		battleUtil.fesJudge = null;
		S.stopReason = reason || '手動停止';
		blog('停止: ' + S.stopReason + ' (ticks ' + S.ticks + ')');
		hluiPublish(true);
		renderBadge();
		return status();
	}
	function status() {
		return {
			version: VERSION,
			running: S.running,
			ticks: S.ticks,
			elapsedMin: S.startedAt
				? Math.round((now() - S.startedAt) / 600) / 100 : 0,
			stopReason: S.stopReason,
			judgeBusy: S.judgeBusy, // 審査員詳細の取得中 (sc-auto が興味値ダイアログを閉じないための公開フラグ)
			config: Object.assign({}, config),
			deck: battleUtil.deckInfo,
			judges: battleUtil.judgeInfo,
			fes: battleUtil.fesInfo,
			fesJudge: battleUtil.fesJudge,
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
				badge.id = 'sc-battle-badge';
				badge.style.cssText =
					'position:fixed;left:8px;bottom:8px;z-index:99999;cursor:pointer;' +
					'background:rgba(20,20,30,.85);color:#eee;border:1px solid #556;' +
					'border-radius:6px;padding:4px 8px;font:11px monospace';
				badge.addEventListener('click', function () {
					if (S.running) stop('バッジから停止');
				});
				document.body.appendChild(badge);
			}
			badge.textContent = '⚔ scBattle ' +
				(S.running ? '実行中 ticks=' + S.ticks : '停止') +
				(S.running ? ' (クリックで停止)' : ' (__scBattle.start())');
		} catch (e) { /* バッジは無くても動く */ }
	}
	document.addEventListener('keydown', function (ev) {
		if (ev.key === 'Escape' && S.running) { stop('Esc'); return; }
		if (ev.altKey && ev.shiftKey &&
			(ev.key === 'B' || ev.key === 'b')) {
			if (S.running) stop('Alt+Shift+B'); else start();
		}
	});

	window.__scBattle = {
		version: VERSION,
		config: config,
		start: start,
		stop: stop,
		status: status,
		battleUtil: battleUtil,
	};
	window.__scProbe.__scBattle = window.__scBattle;
	renderBadge();
	try {
		console.log('[sc-battle] template loaded v' + VERSION +
			' — __scBattle.start() で開始');
		if (!probe()) {
			blog("probeが見つかりません")
		} else {

		}
	} catch (e) { /* noop */ }
})();
