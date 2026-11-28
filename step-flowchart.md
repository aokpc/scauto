# sc-step メインロジック フローチャート

`shinycolors-step.user.js` (v0.1.0) の制御フロー。`stepState(snap)` が画面と状態を読み、
`Step.tick` がダイアログ先行処理 → 画面別アクションの順で 1 tick 進める。

## メインループ

```mermaid
flowchart TD
    A["start(opts)<br/>mode / maxMinutes を反映"] --> B["ensureAuto()<br/>sc-auto が止まっていれば maxMinutes 指定で起動<br/>動いていれば上限が短い場合のみ延長"]
    B --> C["ループ開始 (直列 while)"]
    C --> D["sleep(pollMs = 700ms)"]
    D --> E["snapshot 取得 / ticks++"]
    E --> F{"maxMinutes 超過?"}
    F -->|Yes| G["stop(時間上限)"]
    F -->|No| H["step.tick(snap)"]
    H --> I["HLUI へ状態を publish (5 tick 毎)"]
    I --> D
```

## tick: ダイアログ先行処理 → 画面判定

```mermaid
flowchart TD
    T["tick(snap)"] --> S["st = stepState(snap)<br/>season / weeksLeft / fans / stamina / troubleRate<br/>screen: home | schedule | audition | growth | null"]
    S --> D1{"「シーズン１〜４」テキストあり?<br/>(プロデュース目標ダイアログ)"}
    D1 -->|Yes| D1A["閉じる (568,569) をタップ<br/>homeActTick リセット"] --> R["return"]
    D1 -->|No| D2{"「〜挑戦確認」テキストあり?<br/>(最終週ライブ / エキシビション)"}
    D2 -->|Yes| D2A["挑戦する (657,566) をタップ<br/>※ボタン無名のため座標"] --> R
    D2 -->|No| D3{"「休憩確認」テキストあり?"}
    D3 -->|Yes| D3A["ok_button をタップ (657,381)"] --> R
    D3 -->|No| D4{"「成長確認」テキストあり?"}
    D4 -->|Yes| D4A["習得する (657,557) をタップ<br/>staged = false"] --> R
    D4 -->|No| SC{"st.screen は?"}
    SC -->|null| N1{"「〜について」+ N/M<br/>(初回チュートリアル)?"}
    N1 -->|Yes| N1A["閉じる (568,557)"] --> R
    N1 -->|No| N2{"fast4Button / okButton?"}
    N2 -->|Yes| N2A["そのボタンをタップ"] --> R
    N2 -->|No| N3["テキストがあれば<br/>右上 (1100,30) タップでコミュ送り"] --> R
    SC -->|home| HA["homeAction"]
    SC -->|schedule| SA["scheduleAction"]
    SC -->|audition| AA["auditionAction"]
    SC -->|growth| GA["growthAction"]
```

## homeAction (プロデュースホーム)

```mermaid
flowchart TD
    H0["homeAction"] --> H1{"同じ週で行動済み<br/>かつ 8 tick 未満?"}
    H1 -->|Yes| HX["何もしない (二重タップ防止)"]
    H1 -->|No| H2{"restPending?"}
    H2 -->|Yes| H2A["btnRest をタップ<br/>→ 休憩確認ダイアログは tick 先行処理で確定"]
    H2 -->|No| H3{"今週まだ成長確認していない?"}
    H3 -->|Yes| H3A["btnGrowth をタップ → 成長画面へ"]
    H3 -->|No| H4["produceButton をタップ<br/>→ スケジュール画面へ<br/>※1回目は目標ダイアログが開く"]
```

## scheduleAction (スケジュール選択)

```mermaid
flowchart TD
    S0["scheduleAction"] --> S1{"今週行動済み?"}
    S1 -->|Yes| SX["何もしない"]
    S1 -->|No| S2{"トラブル率 > troubleRest (8%)<br/>または 体力 ≤ staminaRest (20%)?"}
    S2 -->|Yes| S2A["戻る (back_button)<br/>restPending = true"]
    S2 -->|No| S3{"ファン不足 (シーズン目標未達)<br/>かつ 残り週 > 1?"}
    S3 -->|Yes| S3A["オーディションタブ (110,425) へ"]
    S3 -->|No| S4["特化施設 (mode のレッスン) を探す"]
    S4 --> S5{"選択中スロット == 特化施設?"}
    S5 -->|No| S5A["施設カードをタップ (選択)"]
    S5 -->|Yes| S5B["decisionButton をタップ<br/>sleep 2000ms"]
```

## auditionAction (オーディション&ライブ)

```mermaid
flowchart TD
    A0["auditionAction"] --> A1{"今週行動済み?"}
    A1 -->|Yes| AX["何もしない"]
    A1 -->|No| A2{"ファン目標達成済み<br/>かつ ライブではない?"}
    A2 -->|Yes| A2A["scheduleControllButton で<br/>レッスンへ戻る"]
    A2 -->|No| A3{"成功率 ≥ auditionMinRate (80%)?"}
    A3 -->|Yes| A3A["decisionButton をタップ<br/>sleep 2000ms"]
    A3 -->|No| A4{"scanCount < 5?"}
    A4 -->|Yes| A4A["arrowNext で次の候補へ<br/>scanCount++"]
    A4 -->|No| A4B["候補なし → レッスンへ戻る"]
```

## growthAction (成長) — ロックステップ割り振り

値・上限に制限はない。ただし現在値が基準値 (config.valueTargets: 特化 1000 / その他 700 / メンタル 500) 以上では、その属性の pt 残量が config.reservePt (200) 未満になったら強化をやめる。
属性の優先順は 特化 → その他 → メンタルで、1 回の訪問で 1 属性だけ処理する。

```mermaid
flowchart TD
    G0["growthAction"] --> G1{"staged?<br/>(前 tick で割り振り済み)"}
    G1 -->|Yes| G1A["習得する (acquire_button) をタップ<br/>→ 成長確認ダイアログは tick 先行処理で確定"]
    G1 -->|No| G2["属性を優先順に走査<br/>基準値以上かつ pt 残量 < 200 の属性はスキップ"]
    G2 --> G3{"現在値 < 上限?"}
    G3 -->|Yes| G4{"ステータス行のコストを<br/>全て払える?"}
    G4 -->|Yes| G4A["ステータス行の max (») をタップ<br/>staged = true"]
    G4 -->|No| G2
    G3 -->|No| G5{"上限行を払える?"}
    G5 -->|Yes| G5A["上限行とステータス行の plus を<br/>交互にタップ (pt が続く限り。<br/>基準値到達後は pt 残量 < 200 で停止) staged = true"]
    G5 -->|No| G2
    G2 -->|全属性処理不可| G6["割り振れる pt がない → 戻る"]
```

## 補足

- okButton / nextButton の汎用ダイアログ送りは sc-auto の担当 (併走前提)。sc-step が持つのは STEP 固有のダイアログ (目標 / 挑戦確認 / 休憩確認 / 成長確認) のみ。
- weekKey (シーズン+週) 単位の actedKey で同じ週の二重実行を防ぐ。STEP は 1週間 = 1ターン。
- ただし決定タップの空振りで週が止まるのを防ぐため、schedule / audition の決定後 30 tick (≈21秒) 経っても同じ画面・同じ週のままなら actedKey を解除して再試行する (警告ログあり)。
- ファン目標: config.fanGoal = {2: 20,000 / 3: 250,000 / 4: 1,000,000} (S4 は SP 換算上限の 100万まで狙う)。最終週 (残り1週) はオーディションへ行かずレッスンする。
- オーディションのファン増加が config.auditionFanMin = {2: 14,000 / 3: 65,000 / 4: 185,000} 以下の候補は受けずに走査を続け、基準以下の候補しかなかった週はスケジュールに戻って特化強化する (auditionSkipKey でその週はオーディションタブへ行かない)。ライブは対象外。
