# シャニマス Pixi 自動操作研究（教育用）

> **本リポジトリは教育用リポジトリです。** PixiJS で描画される
> ブラウザゲーム（`shinycolors.enza.fun`）を題材に、シーングラフの
> 読み取り、画面状態の判定、合成イベントによる自動操作といった
> 技術を学習・検証する目的で公開しています。公式とは関係ありません。

## 研究テーマ

canvas 描画のゲームは DOM から画面内容が読めない。本研究では
PixiJS のシーングラフそのものを読み取ることで、ピクセル認識に
頼らずに画面を理解し、操作できるかを検証している。

実測で分かった前提（2026-11-13〜）:

- PixiJS 4.7.0 が `window.PIXI` に露出している
- stage はグローバル走査では到達できないが、renderer の
  `render()` をラップすれば毎フレームの描画ルートを捕捉できる
- テキストは PIXI.Text の文字列として読める。スプライトの
  テクスチャ名は意味のあるフレーム名（例: `full_screen_button.png`）
- 合成 PointerEvent によるタップがゲーム側に受理される
- メイン canvas は 1136×640、`preserveDrawingBuffer: true`

つまり「シーングラフをスナップショットとして正規化し、ボタン名・
テキスト・画像名で画面を判定し、座標タップで操作する」という
構成が成立する。これを土台に、各モードの自動操作を研究している。

## 構成

土台（プローブ）の上に、用途別のユーザースクリプトを積む形。

| ファイル | 役割 |
|---|---|
| `shinycolors-pixi-probe.user.js` | 土台。`window.__scProbe`。シーングラフ捕捉、スナップショット正規化、画面判定（context）、汎用シーケンサ、ポップアップ UI |
| `shinycolors-battle.user.js` | `window.__scBattle`。オーディション／フェスのバトル操作ヘルパー |
| `shinycolors-auto.user.js` | `window.__scAuto`。画面遷移を見て各処理へ振り分けるコントローラ |
| `shinycolors-wing.user.js` | `window.__scWing`。W.I.N.G.編プロデュースの自動化 |
| `shinycolors-step.user.js` | S.T.E.P.編プロデュースの自動化 |
| `shinycolors-halo.user.js` | say "Halo" 編プロデュースの自動化 |
| `shinycolors-fes.user.js` | フェス周回の自動化 |
| `shinycolors-db.user.js` | `window.__scDB`。コミュ選択肢の効果データベース |
| `shinycolors-tools.user.js` | `scripts/*.js` の単発ツールを束ねた生成物（下記） |
| `shinycolors-hlui.user.js` | ヘッドレス実行時の状態表示・操作用 UI クライアント |
| `shinycolors-time-control.user.js` | 時間操作（フリーズ／ステップ／仮想時計）の実験用。常駐させない |
| `shinycolors-api-hook.user.js` | API 通信の観測実験用 |

### 単発ツール（scripts/）

`__scProbe.tools` に登録して使う単発の自動化。scAuto 実行下でも
動くよう、タップのみで遷移し、タップ前に必ずスナップショットを
読み直し、`__scAuto` の状態には触れない、という規約で書く。

- `pokerProduce.js` — 283ステージ（ポーカー形式プロデュース）の自動化。
  手札の全部分集合を評価して役を選び、ショップ・自由行動・
  ステージ効果変更まで含めて1周を回す
- `beginnerMission.js` — ビギナーミッションの受け取り・進行
- `autoEvolution.js` — アイドルの特訓（進化）の自動化
- `idolRoad.js` — アイドルロードの進行
- `claimAll.js` — プレゼント・ミッションの一括受け取り
- `start*.js` — 各自動化の開始／停止をツールとして呼ぶための入口

`shinycolors-tools.user.js` は `node tool/build-tools.mjs` で
`scripts/*.js` から生成する（生成物は git 管理外）。

### ヘッドレス実行（tool/）

- `tool/chrome/` — ヘッドレス Chrome でゲームセッションを駆動する
  ドライバ。描画を止める no-draw モードで GPU 負荷を抑える
- `tool/scheadless/` — セッション管理サーバ（127.0.0.1:8080）と
  CLI クライアント、Web UI。`poker-run.sh` / `poker-poll.sh` は
  283ステージ自動化の起動・監視用
- `tool/local-loader.user.js` — ローカルの各スクリプトを
  Tampermonkey からまとめて読み込むローダ

## プローブの使い方

### インストール

Tampermonkey（または Violentmonkey）に各 `.user.js` を登録する。
対象は `https://shinycolors.enza.fun/*` と `https://enza.fun/*`、
`@run-at document-start`、`@grant none`（ページ本体のコンテキストで
実行）。プローブはゲーム本体より先に仕掛ける必要があるため、
document-start が確実な環境で使う。読み込み順はプローブが先、
その上に battle / auto / 各モードの順。

### スナップショットと画面判定

```js
__scProbe.snapshot()   // 現在のシーンを正規化したスナップショット
__scProbe.getContext() // 登録した画面定義から現在の画面名を判定
__scProbe.tap('noticeButton')  // ボタン名を指定してタップ
```

スナップショットには表示中の `texts` / `images`
（`{text|file, center, bounds}`）、タップ可能な `buttons` /
`candidates`（`{name, id, path, center, bounds, labels}`）、
URL パス、診断情報が入る。画面判定は条件の配列で定義する:

```js
__scProbe.contexts = [
  { name: 'home', conditions: [{ button: 'produceButton' }], priority: 10 },
  { name: 'any', conditions: [], priority: -1 },  // 受け皿
];
```

条件は `{text}` / `{button}` / `{textUnder}` / `{imageUnder}` /
`{image}` / `{path}` / `{context}` / `{hasContext}`。
部分木の取得は `textsUnder(rootPath)` / `imagesUnder(rootPath)`
（詳細版つき）。

### 汎用シーケンサ

「待つ → tap → 確認」のステップ列（フロー）を実行する。

```js
__scProbe.run([{ waitButton: 'noticeButton' }, { tap: 'noticeButton' }])
__scProbe.run(flow, { dryRun: true })  // tap を送らずログだけ
__scProbe.stop()                       // 停止（Esc でも可）
```

主なステップ: `{tap}` / `{tapPath}` / `{tapImage}` / `{tapText}` /
`{tapAt}` / `{waitButton}` / `{waitText}` / `{waitTextUnder}` /
`{waitImageUnder}` / `{waitPath}` / `{waitGone}` / `{waitContext}` /
`{tool}` / `{sleep}` / `{log}` / `{if, then, else}` / `{repeat, do}`。

安全装置として、停止リクエストでの即時中断、実行ステップ上限
（`maxSteps`、既定200）、各 wait の timeout（既定10秒）がある。
未知の画面ではボタンが現れずタイムアウトで止まるのが基本動作。

### ポップアップ UI

`Alt+Shift+O` または `__scProbe.openUI()` で別ウィンドウを開く。
ゲーム画面のミラー＋ボタン枠（緑＝名前付き、橙＝汎用名、
黄色破線＝candidates）、buttons / candidates / texts / images の
一覧、tap 実験、フロー実行、診断・スナップショット JSON を表示する。
ミラー上の枠をクリックすると、その操作をフロー JSON として
記録しながら実行できる（レコーディング、既定 OFF）。

### 型定義

`sc-probe.d.ts` / `sc-battle.d.ts` / `sc-tools.d.ts` に各 API の
型定義がある。VSCode での補完・型チェック用。

## 検証

`test/*.test.mjs`（26ファイル）で、モック Pixi ゲームや画面
スナップショットのフィクスチャを使って各スクリプトの判定・操作
ロジックを Node 上で検証している。実ゲームでのみ確認できる部分は
未検証として区別する。

## 注意

- enza 利用規約は「ツール等を使用して情報を取得する行為」や
  プログラムの改変・解析を禁止事項に挙げており、アカウント
  利用停止の対象になり得る。本リポジトリは技術の学習・検証を
  目的とした教育用であり、利用は自己責任。調査が終わったら
  スクリプトを無効化／削除すること
- スナップショットやレポート JSON には画面上のテキスト
  （プロデューサー名など）が含まれる。外部に共有する前に
  中身を確認すること
- ガシャ・購入・プロデュースの決定など取り消せない操作を含む
  フローは、dry-run → 1ステップずつ実実行で確かめてから流すこと
