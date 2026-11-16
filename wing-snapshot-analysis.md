# W.I.N.G. 4画面スナップショット分析 (2026-11-16)

対象: p-home.json (プロデュースホーム) / p--2.json (行動選択・レッスンお仕事タブ) /
p-.json (行動選択・オーディションタブ) / p--3.json (振り返り・スキルボード)
いずれも /produce、シーズン1・週1相当の同一セッション。

## 1. プロデュースホーム (p-home)
- シーズン: text「シーズン 1」 ✓
- 残り週: 画像ファイル名 `text_week_8.png` → あと8週 ✓ (数字は画像)
- アイドルランク: `icon_idol_rank_e.png` ✓
- テンション: `icon_tension_s_3.png` ✓
- 思い出Lv: `text_memory_appeal_level_0.png` ✓ / 次レベルまで: text「あと」「1」 ✓
- 流行: `produce_top_trend_da_vo_vi.png` のファイル名順 = 1位Da 2位Vo 3位Vi ✓
- ヘッダーの数値「999」(ランクアイコン横): シーズンのファンノルマまでの残り人数
  (圭介確定, 2026-11-16)。S1ノルマ1,000 − 現在ファン1 = 999 でパネル側とも一致。
  → ホーム画面だけで fans = ノルマ[season] − この数値 が導ける。
- Vo/Da/Vi/Me/SP: この画面には無い (スケジュール画面のパネルで読む)
- ファンノルマ表示: この画面には無い
- 体力: ゲージは直接読まない (圭介方針, 2026-11-16)。体力状態はスケジュール画面の
  トラブル率で判断し、8% を超えたら休む。→ ゲージの読み方検証は不要になった。
- ボタンは全部名前付き: produceButton / btnRest / reflectionButton / btnTrend /
  btnUnit / btnItem / btnCloth / btnHome / btnOption ✓

## 2. 行動選択・レッスン/お仕事 (p--2)
- 現在ステータスが下部パネルにテキストで読める ✓
  Vo/Da/Vi/Me = 50、SP = 0、ファン = 1 (ヘッダーの残り999 + 現在1 = ノルマ1,000 で整合)
- トラブル率: text「0」 ✓
- 施設は6つ横並びボタン。名前があるのは vocalLesson (左端) と radioWork (4番目) のみ。
  同定は各施設の画像 `action_table_action_button_N_no_gauge.png` の N で行う
  (圭介指定, 2026-11-16): 1=vocal / 2=dance / 3=visual / 4=radio / 5=talk / 6=雑誌。
  左端=vocalLesson・4番目=radioWork とも一致する。
- サポート配置: 各施設に `images/content/characters/icon_circle/NNN.png` (キャラID) が
  あり、誰が・何人いるか読める ✓。絆ゲージは `friendship_gage_25.png` のように
  ファイル名に数値 (25) が入る。
- 増加量表示は信用しない: 選択中行動の主パラメータの base 値だけ実値
  (Vo +21 / SP +5 / ファン +32)。他は +2000 / +3000 / +30000 / +3000000 / +??? の
  ダミー文字列が同位置に重なって描画されている (bounds がほぼ完全一致)。
  → produceState では増加量を使わない。
- Excellent 表示: 今回のスナップには無し (未確認)。
- 約束マーカー: 施設詳細の `icon_notice_balloon.png` が候補だが未確定。

## 3. 行動選択・オーディション (p-)
- エントリーは横スワイプのカルーセル (name: contentList, endSwipe)。
  表示中は1件だけで他は画面外 (x≈2800〜3200)。arrowNext ボタンで送れる。
- オデ名はバナー画像 `images/content/produce_auditions/banner/001.jpg` 等の番号のみ
  → 番号→名前の対応表が別途必要。
- 出場条件: テキストで読める ✓ (「アイドルランクF以上」「アイドルランクE以上」)
- 難易度らしき数値: 各エントリーに「1」「2」「3」「5」 ✓
- 推奨パラメータ (Vo/Da/Vi/Me の下の数値): 「---」で読めない ✗
- 流行: `trend_icon_dance/vocal/visual.png` のツリー並び順 = 順位 ✓ (ホームと一致)
- エントリー自体に tap 系イベントは無く、選択はカルーセル + decisionButton (決定)
  方式と推定。
- 準決勝・決勝の入口: シーズン1のこのスナップには無し。別途確認が要る。

## 4. 振り返り・スキルボード (p--3)
- パネル種別はアイコン画像で判別 ✓
  ライブスキル = `active_skills/icon/10002.png` 等 (番号まで特定可)
  パッシブ = `passive_skills/icon/20002.png` 等
  上限UP = `limit_break_skills/icon/90002.png` 等
- 必要SP: パネルごとのコスト text (20/30/40/50) ✓ / 所持SP: text「0」 ✓
- 金パネル: `skill_panel_base_gold.png` / `skill_panel_lock_gold.png` で判別 ✓
- ロック状態: `skill_panel_lock.png` の有無 ✓
  `layer_skill_panel_white.png` (6枚) / `layer_skill_panel_gray.png` (54枚) が
  取得可否の手がかり。隣接制約そのものは読めないが実質判定は可能 (要1回検証)。
- ボードは P + サポート5人分の6ボード × 10パネル (この時点)。
  パン/ズーム式で画面外パネル多数 (中心が負座標) → タップ前に表示範囲チェックが要る。
- イベント: ボードに selectPanel、画面に acquireSkillPanel がある。

## produceState() — 実装済み (2026-11-16, __scAuto.produceState)
shinycolors-auto.user.js に実装。produceState(snap) / produceState([snap,...]) で
複数画面をマージでき、引数なしなら snapshot() を取る。例外は投げない。
主な返り値: season / weeksLeft / idolRank / tension {grade, level} / memoryLevel /
memoryNext / trend / headerNumber (ノルマまでの残り) / fanQuota / fans /
status {vo,da,vi,me,sp,fan} / troubleRate (8%超で休む方針) /
facilities [{slot, name, texture, center, supports:[{id, bond}]}] /
noticeBalloon / detailBond /
auditions [{banner, level, condition, recommended:null, visible, center}] /
skillBoard {sp, panels:[{type:'live'|'passive'|'limit', icon, iconId, cost, gold,
locked, white, center, onScreen}]} / screens / warnings。
context も追加: produce-schedule (priority 2) / produce-audition (2) /
produce-skillboard (3)。
検証: test/produce-state.test.mjs が実スナップ4件 (test/fixtures/ にコピー) で
全7件通過。読み取りはパス位置ではなくアイコン+近傍テキストの幾何で拾う方式
(オーディション側の同名アイコンやダミー増加量に惑わされないため)。

## オーディションの未開放 (2026-11-16 実機スナップで確定)
- 未開放エントリ (banner 004) には `audition_content_base_mask.png` と
  `rule_dialog_base.png` (「出場条件」+ 条件テキスト) がエントリ配下に付く。
  開放済みの 001〜003 には無い。表示中 (選択位置) でも付いたまま。
- なお `audition_banner_overlay.png` は未選択エントリ側のマーカー (ロックではない)。
- produceState の auditions に `locked` を追加し、produceAuditionAction の
  候補から除外した。検証: produce-state 8件 / produce-auto E2 (表示中の
  未開放を選ばず arrowNext) を追加し全通過。

## 自動実行 — 実装済み (2026-11-16, sc-auto の produceTick)
攻略フローチャートを shinycolors-auto.user.js の produceTick として実装
(フローチャート図はコード内コメント)。要点:
- 各 tick で現在画面の snap を4画面分 (home/schedule/audition/skillboard) の
  最新として保持し、produceState に配列でマージさせて state を更新する。
- 特化型は config.mode (1 vocal / 2 dance / 3 visual) でユーザーが指定。
- フロー: ホーム (休み pending → btnRest / SP が skillSp 以上で同一週は1回だけ
  (ループ防止) reflectionButton / 他は produceButton) → スケジュール (トラブル率 >8% は
  戻って休む / 特化が流行1・2位の週はオーディションへ / メンタル目標未満は
  ラジオ / SP 不足はトーク / 他は特化レッスン (雑誌には行かない —
  ファンはオーディションで稼ぐ方針、2026-11-16 圭介指定)、
  施設タップ→decisionButton) → オーディション (条件を満たす最高レベル、
  カルーセルは arrowNext、ノルマ未達のときだけ) → スキルボード (序盤は特化ライブ >
  上限UP、中盤以降は上限UP優先で取得、無ければ戻る)。
- 数値は全部 config (produce / mode / mentalTarget / auditionMental /
  spTarget / audition / skill / skillSp)。
- 検証: test/produce-auto.test.mjs 全9シナリオ通過 (実スナップ+加工)。

## ガイダンス表示 (2026-11-16 実機スナップ×2 で確定)
- 残り1週 (text_week_1) でファン数未達 (554/1000) の時に発生する、
  produce_guidance のマスク付き推奨表示。閉じるボタンは無く回避不可能。
  - ホーム: recommend_audition.png + to_audition_button.png (568,494)
  - オーディション画面: recommend_reflection.png + to_reflection_button.png
- sc-auto の対応: produceTick で画面アクションより優先し、to_*_button.png
  があればその中心をタップする (汎用判定なので他の推奨にも追随する)。
  検証: produce-auto に L / M を追加し全通過。
- 副次発見: この状態のオーディションでは推奨パラメータが一部数字で
  読めた ('---' と混在: 100 / 70 / 125 等)。produceState の recommended は
  null のまま (読める条件は未確定・要再調査)。

## スキル習得フロー (2026-11-16 実機スナップ×2 で確定)
- パネルをタップで選択すると acquireButton (acquire_button.png, 右下) が
  出る。それが「習得する」。選択中パネルには skill_panel_selected_frame.png。
  詳細欄にスキル名と効果テキスト、必要 SP が出る。
- ライブスキルが4つ埋まっている状態で習得すると「覚えられるライブスキルは
  4つまでです。忘れるスキルを選択して下さい。」ダイアログ: 現在のスキルが
  行リスト (名前+効果テキスト) で並び、各行右に selectButton、下に
  cancelButton (取得キャンセル)。
- sc-auto の対応: produceSkillboardAction を 忘れるダイアログ →
  acquireButton → パネル選択 の順に処理。忘れるスキルは mode 以外の属性を
  行順で優先 (属性は行テキストの Vocal/Dance/Visual/ボーカル等で判定)、
  無ければ属性なし (メンタル系)、それも無ければ cancelButton で取得を中止。
  検証: produce-auto に J (習得する) / K・K2 (mode 別の忘れる選択) を追加し全通過。

## 未確定リスト (次に要るもの)
1. ~~ヘッダー「999」の意味~~ → 解決 (ノルマまでの残りファン数)
2. ~~施設スロットの同定~~ → 解決 (action_table_action_button_N_no_gauge の N で判別)
3. ~~体力ゲージの読み方~~ → 不要 (トラブル率 8% 超で休む方針に決定)
4. オデのバナー番号→名前対応 — 各バナーを開いたところのスナップ
5. Excellent / 約束マーカー — 後回し (圭介, 2026-11-16)。約束は sc-auto で自動キャンセルする方針。
6. 準決勝・決勝の入口 — シーズン4のスナップ
