# sc-auto プロデュース自動化フローチャート

`shinycolors-auto.user.js` の `produceTick` の現行フロー (2026-11-16 時点)。
各 tick で現在画面の snap を4画面分 (home / schedule / audition / skillboard)
保持し、`produceState` にマージさせて state を更新してから判断する。

```mermaid
flowchart TD
    START["tick: 現在画面の snap を保持し<br/>produceState をマージ更新"] --> PRE{"コミュ / バトル中?"}
    PRE -->|はい| SEMI["セミオート側に任せる<br/>(コミュ送り・選択肢・バトル自動呼び出し)"]
    PRE -->|いいえ| GUIDE{"ガイダンス表示中?<br/>(to_*_button.png)"}
    GUIDE -->|はい| GTAP["推奨ボタンを押す (最優先)<br/>残り1週・ファン未達の強制イベントはこれに乗る<br/>例: recommend_audition → recommend_reflection"]
    GUIDE -->|いいえ| SCREEN{"現在の画面は?"}

    SCREEN -->|ホーム| HF{"決勝/準決勝期間?<br/>(produceButton のタグ画像)"}
    HF -->|はい| HF2{"SP ≥ skillSp (50)<br/>かつ このステージで振り返り未訪問?"}
    HF2 -->|はい| HREFL
    HF2 -->|いいえ| HFIN["produceButton (準決勝/決勝へ)<br/>→ OKダイアログは okneed が処理"]
    HF -->|いいえ| H1{"休む予定? (restPending)"}
    H1 -->|はい| HREST["btnRest (休む)"]
    H1 -->|いいえ| H2{"SP ≥ skillSp (50)<br/>かつ 今週まだ振り返り未訪問?"}
    H2 -->|はい| HREFL["reflectionButton (振り返りへ)"]
    H2 -->|いいえ| HPROD["produceButton (スケジュールへ)"]

    SCREEN -->|スケジュール| S1{"トラブル率 > 8%?"}
    S1 -->|はい| SBACK["back_button で戻る<br/>(restPending を立ててホームで休む)"]
    S1 -->|いいえ| S2{"シーズン 2 以降 かつ<br/>特化 (mode) が流行 1 位<br/>かつ メンタル > auditionMental<br/>かつ ノルマ未達?<br/>(シーズン 1 はオーディションに行かない)"}
    S2 -->|はい| STAB["オーディションタブへ"]
    S2 -->|いいえ| S3{"施設の決定: 候補を必要度順に並べ<br/>(メンタル不足 → ラジオ、SP 不足 → トーク、<br/>特化レッスン)、サポートが配置されている<br/>施設を優先 (いなければ必要度順の先頭)"}
    S3 -->|"候補: メンタル < mentalTarget"| RADIO["ラジオ (radioWork)"]
    S3 -->|"候補: SP < spTarget (50)"| TALK["トーク (talkWork)"]
    S3 -->|"候補: 常時"| LESSON["特化レッスン (mode)<br/>※ 雑誌には行かない (ファンはオーディションで稼ぐ)"]
    RADIO --> SDEC["施設タップ → decisionButton で実行"]
    TALK --> SDEC
    LESSON --> SDEC

    SCREEN -->|オーディション| A1{"今週 出場/見送り済み?"}
    A1 -->|はい| ANOP["何もしない"]
    A1 -->|いいえ| A2{"SP ≥ skillSp (50)<br/>かつ 今週まだオデ前取得なし?"}
    A2 -->|はい| ASKILL["skillBoardControllButton<br/>(このタブの振り返りボタンでスキル取得)"]
    A2 -->|いいえ| A3{"候補: 未開放でなく<br/>ランク条件を満たす最高レベル"}
    A3 -->|表示中| AENTER["decisionButton で出場"]
    A3 -->|画面外| ASWIPE["arrowNext で送る (最大6回)"]
    ASWIPE --> A3
    A3 -->|候補なし / 送り切った| AGIVE["レッスンタブへ戻る (今週は見送り)"]

    SCREEN -->|スキルボード| B1{"忘れるスキル選択ダイアログ?"}
    B1 -->|はい| BFORGET["mode 以外の属性のスキルを選ぶ<br/>(無ければ属性なし、それも無ければキャンセル)"]
    B1 -->|いいえ| B2{"選択中パネルに<br/>習得するボタンあり?"}
    B2 -->|はい| BACQ["acquireButton (習得する)"]
    B2 -->|いいえ| B3{"取得可能・未ロック・画面内のパネル?"}
    B3 -->|はい| BPANEL["優先順でタップして選択<br/>序盤: 特化ライブ > 上限UP<br/>シーズン3〜: 上限UP > 特化ライブ > 他ライブ > パッシブ<br/>(同順位は金パネル優先・低コスト優先)"]
    B3 -->|いいえ| BBACK["backButton で戻る"]
```

## 閾値 (config)

| キー | 値 | 意味 |
|---|---|---|
| mode | 2 (1 vocal / 2 dance / 3 visual) | 特化型 (ユーザーが指定) |
| mentalTarget | {1:100, 2:150, 3:250, 4:300} | メンタルがこれ未満ならラジオ |
| auditionMental | {1:100, 2:150, 3:250, 4:300} | メンタルがこれ以下ならオーディションに行かない |
| spTarget | 50 | SP がこれ未満ならトーク |
| skillSp | 50 | 振り返りに行く SP の目安 |
| トラブル率 | 8% 超 | スケジュールで読んで、超えたら休む (体力ゲージは読まない) |
