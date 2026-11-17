# バトル自動戦闘フロー (shinycolors-battle.user.js)

`__scBattle` の現在の動作フロー。パスは `config.gamemode` で切り替わる
(0 = オーディション: skillLayer `/0/0/8`、1 = フェス: `/0/0/9`)。

## 全体: 開始 → 初期化 → メインループ

```mermaid
flowchart TD
    A["__scBattle.start()"] --> B{"__scProbe がある?"}
    B -->|ない| B1["エラーで終了"]
    B -->|ある| C["ループ開始 (pollMs ごと)"]
    C --> D{"gamemode = 0<br/>(オーディション)?"}
    D -->|はい| E["fetchDeck(): 一時停止 &gt; スキルタブから<br/>デッキ取得 (1回だけ、deckBusy 中は tick しない)<br/>P 本人ステを config.stats へ (未設定時)"]
    D -->|いいえ| F["デッキ取得はしない"]
    E --> G{"config.judgeDetail?"}
    F --> G
    G -->|はい| H["readJudgeInterests(): 各審査員をタップして<br/>詳細ダイアログの興味値 (現在 / 最大) を取得<br/>(judgeBusy 中は tick しない)"]
    G -->|いいえ| I["取得しない (ゲージ推定のみ)"]
    H --> J["loop(): snapshotWithTree を取得"]
    I --> J
    J --> K{"上限チェック<br/>maxMinutes 経過 / probe 消失"}
    K -->|該当| K1["stop() (deckInfo / judgeInfo をクリア)"]
    K -->|継続| L["tick → run1turn"]
    L --> J
```

## 1ターン (run1turn)

```mermaid
flowchart TD
    A["run1turn (locked 中は入らない)"] --> B{"手札アイコン<br/>active_skills/icon/1000* がある?"}
    B -->|ない| B1["lastfail を立てて戻る"]
    B -->|ある| C{"skillSelectLayer が表示中?"}
    C -->|非表示| C1["lastfail を立てて戻る"]
    C -->|表示| D{"lastfail から 1 秒以上<br/>経っている?"}
    D -->|まだ| D1["何もせず戻る (反応遅延の扱い)"]
    D -->|経過| E["審査員ゲージ幅を state.judge へ反映<br/>turn++ / 退場した審査員を記録"]
    E --> F{"思い出ゲージ満タン<br/>(icon_heart_100)?"}
    F -->|いいえ| G["skill() 通常スキル"]
    F -->|はい| H{"shouldMemory()?"}
    H -->|撃つ| I["mskill() 思い出アピール"]
    H -->|温存| G
    G --> J["locked 解除 → 次の tick へ"]
    I --> J
```

### shouldMemory (config.memory)

- `now`: 満タンなら即撃つ (従来動作)
- `la` (デフォルト): 審査員の HP が残りわずかな時に撃つ (LA 用)。
  実体力ベースで判定する: 全体値は審査員詳細読みの実数、現在値は
  ライブなゲージ割合 × 全体値で推定し、残り HP が
  `config.memoryLaThreshold` (デフォルト 5000、実数) 以下になった
  審査員のうち、残り HP が最も少ない者を直接仕留めにいく。
  退場した審査員がいても、残りの HP が十分なら撃たない。
  judgeInfo (全体値) が無い場合は実体力判定をしない

## skill(): 通常スキル

```mermaid
flowchart TD
    A["手札の skillIcon を集める<br/>(skillBase の子から)"] --> B["pickJudge() で対象審査員を固定"]
    B --> C{"config.cardDetail かつ<br/>対象審査員がいる?"}
    C -->|はい| D["各札をタップして詳細を読む (readCardDetail)<br/>名前 / 倍率 / 基礎能力 / バフ%<br/>予測 = 基礎能力 × (1+バフ) × 倍率 × Excellent (一致で 2)"]
    D --> E{"全札読めた?"}
    E -->|はい| F["予測最大の札が勝ち札<br/>(最後に読んだ札でなければ打ち直す)"]
    E -->|いいえ| G["フォールバックへ"]
    C -->|いいえ| G
    G --> H{"config.stats がある?"}
    H -->|ある| H1["同倍率仮定で予測: 2 × ステータス<br/>× Excellent (一致で 2)、最大の札"]
    H -->|ない| H2["特化 (mode) 札 → 10001 → 10002 → 10003<br/>の順で最初に見つかった札"]
    F --> I["選択確認ガード (waitSelected)"]
    H1 --> I
    H2 --> I
    I --> J{"選択 UI (スキル詳細 /<br/>ターゲット矢印) が出た?"}
    J -->|出ない| J1["審査員詳細が出ていたら閉じる<br/>→ 札を 1 回打ち直す"]
    J1 --> J2{"再度確認できた?"}
    J2 -->|できない| J3["lastfail を立ててこのターンは見送る<br/>(審査員は叩かない)"]
    J -->|出た| K["tapJudge(): 対象審査員をタップ"]
    J2 -->|できた| K
    K --> L["timingGauge(): フェスのタイミングゲージ目押し<br/>(プロデュースでは対象が無く即終了)"]
    L --> M["3 秒待ってターン終了"]
```

## mskill(): 思い出アピール

```mermaid
flowchart TD
    A["icon_heart_100 をタップ"] --> B{"選択 UI が出た? (waitSelected)"}
    B -->|出ない| B1["審査員詳細が出ていたら閉じる<br/>→ ハートを 1 回打ち直す"]
    B1 --> B2{"再度確認できた?"}
    B2 -->|できない| B3["lastfail を立てて見送る"]
    B -->|出た| C["tapJudge(): LA 対象 (最も HP の残り少ない審査員)<br/>がいればその審査員、いなければプラン対象をタップ"]
    B2 -->|できた| C
    C --> D["memoryRoulette(): 画面中央に<br/>good パネルが来た瞬間に中央タップ"]
    D --> E["左上タップで閉じて 3 秒待つ"]
```

## 審査員の決定 (planTarget / pickJudge / judgePresent)

```mermaid
flowchart TD
    A["planTarget(): 本命審査員"] --> B{"config.plan"}
    B -->|spec / trend 未設定| B1["特化審査員 judge[mode]"]
    B -->|trend1| B2["流行 1 位の審査員"]
    B -->|trend2| B3["流行 2 位の審査員"]
    B -->|auto| B4{"特化の流行順位"}
    B4 -->|1 位| B2
    B4 -->|2 位| B3
    B4 -->|3 位| B2
    B1 --> C["pickJudge(): 本命 → 流行順 → 番号順に<br/>在席している最初の審査員 (全員退場なら null)"]
    B2 --> C
    B3 --> C
    C --> D{"judgePresent(j)?"}
    D --> D1["ゲージ幅プロキシ (幅が満タン扱い = 退場)<br/>かつ judgeInfo があれば実数で判定<br/>(現在値が最大に達したら退場)"]
```

## 補足

- 札アイコン (10001〜10003) は属性しか表さない。実倍率はタップ後の
  詳細でしか読めないため、cardDetail 経路では全札を順に開いて読む。
- 審査員詳細の興味値は「興味値」ラベルの兄弟テキストから読む。
  画面全体の最初の「N/M」はライバルの体力 (300/300) なので使わない。
- 選択確認ガードは、札タップが処理されなかった場合に未選択のまま
  審査員を叩いて審査員詳細ダイアログを開いてしまう事故への対策。
- stop() で deckInfo / judgeInfo はクリアされる。Esc / バッジクリック /
  Alt+Shift+B でも停止できる。
