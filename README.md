# シャニマス Pixi プローブ (Phase 0 / 読み取り専用)

> **本リポジトリは教育用リポジトリです。** PixiJS のシーングラフや
> ユーザースクリプト等の技術を学習・検証する目的で公開しています。

`shinycolors.enza.fun`（enza-game.js / PixiJS）の描画構造を調べるための
Tampermonkey / Violentmonkey 用ユーザースクリプト。
Phase 0 の目的は自動操作ではなく、検討メモの5つの分岐点に実機で答えること。

| # | 知りたいこと | レポートの場所 |
|---|---|---|
| Q1 | `window.PIXI` は露出しているか（VERSION・主要キー） | `q1_pixiGlobal` |
| Q2 | stage / renderer にグローバルから到達できるか | `q2_stageAccess` |
| Q3 | テキストは PIXI.Text の文字列で読めるか（ダメなら fillText 経由か） | `q3_textReadability` |
| Q4 | テクスチャ名に意味があるか、ハッシュ化されているか | `q4_textures` |
| Q5 | シーン遷移で URL は変わるか（SPA ルーティング観測） | `q5_urlRouting` |

補助として、canvas の一覧と getContext の種類・属性（`canvases`）、
読み込まれた JS の URL 一覧（`scripts`）も記録する。

## 読み取り専用の範囲

- 合成マウス / ポインタイベントの送信は**しない**（自動操作なし）
- ゲーム側関数の呼び出しは**しない**（手動ダンプ時に `getBounds` /
  `getGlobalPosition` / `eventNames` など状態を変えない取得系だけ呼ぶ）
- ネットワーク送信は**しない**（結果はローカルで JSON 保存 / コピーのみ）
- `getContext` の属性改変（`preserveDrawingBuffer` 強制など）は**しない**。
  フックは取得の記録だけで、戻り値は素通しする

## インストール

1. Tampermonkey（または Violentmonkey）に新規スクリプトを作成し、
   `shinycolors-pixi-probe.user.js` の中身を貼る
2. 対象は `https://shinycolors.enza.fun/*` と `https://enza.fun/*`、
   `@run-at document-start`、`@grant none`（ページ本体のコンテキストで実行）
3. ゲームを開き、開発者コンソールに
   `[sc-probe] installed v0.1.0 (readyState=…, resources already loaded=N)`
   が出ることを確認する

### document-start の取りこぼし判定

フックはゲーム本体より先に仕掛ける必要がある。コンソールの
`resources already loaded` が大きい、またはレポートの `canvases[].contexts`
が空（ゲームの WebGL コンテキストを取りこぼした疑い）の場合は、
ブラウザ / スクリプトマネージャ側の早期注入が効いていない可能性がある。
その場合は Firefox + Violentmonkey 等、document-start が確実な環境を試す。

## 型定義 (VSCode 用)

`sc-probe.d.ts` に `__scProbe` (と併用スクリプトの `__scTime`) の
型定義がある。フローや context 定義を VSCode で書くときの補完・
型チェック用。

- TypeScript: tsconfig の include に含めるか、冒頭に
  `/// <reference path="./sc-probe.d.ts" />`
- JavaScript: 編集する .js の冒頭に同じ reference を書けば補完が効く
  (型チェックも欲しければ先頭に `// @ts-check` も)
- 型の中心: `ScFlow` / `ScStep` (ステップの判別共用体)、`ScCondition`、
  `ScContextDef`、`ScSnapshot`、`ScRunResult` など
- 利用サンプル兼検証: `test/types-sample.ts`
  (`tsc --noEmit --strict` で検証済み。未知ステップや型違いを
  `@ts-expect-error` で弾けることも確認している)

## 使い方

1. ログインしてゲーム画面に入る
2. 右下に `sc-probe` バッジが出る（クリックでポップアップ UI を開く。`Alt+Shift+O` でも切替）
3. 特徴的な画面ごとに「ダンプ」を押し、続けて「JSON保存」で残す。
   推奨: ホーム / プロデュース / オーディション / コミュ再生中
4. 保存した JSON を Muse に渡す → Q1〜Q5 の判定から Phase 1
   （stage ダンプの JSON 正規化）の設計が決まる

コンソールからも操作できる:

```js
__scProbe.report()    // レポート生成（stage ダンプ込み）
__scProbe.scan()      // stage 候補の走査だけ
__scProbe.download()  // レポートを JSON 保存
```

## Phase 2 (v0.3.0): スナップショット / オーバーレイ / tap 実験

正規化（Phase 1 の normalize.mjs と同じ規則）をページ内で実行できる。

```js
__scProbe.snapshot()              // 現在のシーンのスナップショット
__scProbe.openUI()                // ポップアップ UI を開く (v0.5.0〜、下記)
__scProbe.highlight('shopButton') // 特定ボタンだけマゼンタで強調
__scProbe.tap('noticeButton')                 // 手動1回だけの tap 実験 (既定: pointer 列)
__scProbe.tap('noticeButton', { seq: 'touch' }) // 列の切替: pointer / touch / mouse / full
```

- tap 実験はパネル／ポップアップ UI からも実行できる（ボタン名入力＋列
  セレクト＋「タップ実験」）。送信後 700ms のスナップショット差分で
  `changed` を判定し、パネルとコンソール (`tap result:`) に出す

## ポップアップ UI (v0.5.0)

ページ内オーバーレイは廃止し、UI は `window.open` の別ウィンドウに出す。

- 開き方: パネルの「ポップアップUI」ボタン / Alt+Shift+O /
  `__scProbe.openUI()`。ポップアップブロッカー対策として、初回は
  ボタンクリック（ユーザー操作）から開くのが確実
- 内容: ゲーム画面のミラー（本体 canvas は preserveDrawingBuffer:true の
  ため転写できる）＋ボタン枠（緑 = 名前付き、橙 = 汎用名 `button`、
  黄色破線 = candidates、マゼンタ = ハイライト）、buttons / candidates /
  texts の一覧（行クリックでハイライト、各行に tap ボタン）、
  tap 実験、フロー実行 UI、診断・スナップショット JSON
- 1秒ごとに自動更新。ウィンドウを閉じると更新も止まる
- 互換のため `__scProbe.overlay(true/false)` はポップアップの開閉として動作する

### レコーディング (v0.6.0)

- REC ON（既定）の状態でミラー上のボタン枠をクリックすると、
  `{tapPath: '<そのボタンのパス>'}` がポップアップ側のフロー JSON の
  末尾に追加され、同時にゲームへ tap が実行される
- 重なった枠では最小面積の枠（最前面の部品）を採る
- 枠の外をクリックした場合は `{tapAt: [x, y]}` として記録＋実行する
  （シナリオ送りのような全面タップ用）
- REC OFF にすると記録も実行もせず、クリックはハイライト選択だけになる。
  誤爆防止に、眺めるだけのときは OFF 推奨
- 記録した JSON はそのまま「フロー実行」で再生できる

## 画面判定 getContext (v0.13.0)

「今どの画面か」を名前で判定する。事前に画面定義を登録しておく:

```js
__scProbe.contexts = [
  { name: 'home', conditions: [{ button: 'produceButton' }], priority: 10 },
  { name: 'idolSelect', conditions: [
    { textUnder: ['(render-hook root)/2', 'アイドル'] },
    { text: 'アイドルを選択' },
  ], priority: 20 },
  { name: 'any', conditions: [], priority: -1 },  // 受け皿
];
__scProbe.getContext();  // → 全条件を満たす中で priority 最大の name (無ければ null)
```

- `conditions` は `if` と同じ条件オブジェクトの配列
  (`{text}` / `{button}` / `{textUnder}` / `{imageUnder}` / `{path}` /
  `{context}`)。全て満たした定義がマッチする
- 複数マッチしたら priority が大きい方が勝ち (同点は定義順で先勝ち)。
  priority 省略時は 0。条件を満たさない定義は priority が大きくても除外
- `conditions: []` は常時マッチ (低 priority の受け皿用)
- `__scProbe.matchContexts()` はマッチした定義を priority 降順で全部返す
- 定義の差し替えは `__scProbe.contexts = [...]` の代入、
  `__scProbe.contexts.push(...)`、`__scProbe.setContexts([...])` のどれでも
- 条件評価で例外が出た条件は「満たさない」として扱う
- conditions の中に `{context: '他画面名'}` と書いて、他の画面定義を
  参照することもできる (v0.13.1)。評価は二相: まず context 参照を
  含まない定義だけで「素の画面」を決め、次に参照を含む定義をその
  素の画面への参照として評価し、全体から priority で勝者を選ぶ。
  自己参照 (`{context: 自分自身}`) は常に false、参照先がまた context
  参照を含むチェーンは解決されない
- ポップアップの状態行に `ctx=<現在の context>` が表示される
- シーケンサ: `{waitContext: '画面名', timeout?}` でその画面になるまで
  待てる。`{if: {context: '画面名'}}` は「現在の context がその名前か」
  (マッチ集合に入っているか、ではない点に注意)
- `{if: {hasContext: '画面名'}}` は逆に「その定義の conditions が
  全て true か」(勝者でなくてもよい) で判定する (v0.13.2)。
  context 定義の conditions の中でも使える。未定義の名前は false、
  hasContext の循環参照は false として打ち切る

## 時間操作は別スクリプトに分離 (v0.12.0)

v0.7.0–v0.11.0 で本体に搭載した時間操作系 (rAF ゲートのフリーズ/
ステップ/低速、仮想時計 performance.now / Date / AudioContext、
タイマーゲート、メディア速度) は、本体から撤去して
`shinycolors-time-control.user.js` に移した。必要なときだけ
Tampermonkey で有効化して併用する。API は `window.__scTime`
(`freeze()` / `thaw()` / `step(n)` / `setSpeed(x)` /
`setClock({perf,date,audio})` / `setTimerGate(bool)` /
`setMediaRate(x)` / `state()`、Alt+Shift+F でフリーズ切替)。
本体プローブはページの時計・タイマー・rAF に一切触らない。

分離までの実機所見 (2026-11-13、フェスのタイミングゲージ):
- 照準ノードは timingGaugeGroup の子 (…/0/0/12/3、横移動のみ)。
  フリーズ中は座標が動かず、位置はフレーム時に実時間ソースから計算
- 最終的に効いたのは「Date コンストラクタの差し替えを
  document-start から既定 ON」にする構成 (v0.11.0)。ゲーム初期化時に
  捕捉されたネイティブ Date 参照が駆動源だった。ゲージは遅くなった
- ただし長時間フリーズでページ内 Date が実時間から遅れるなど
  副作用が大きいため、常駐はさせない判断で分離した

## 部分木からの情報取得 (v0.12.0): 条件分岐の材料

`rootPath` 以下の表示中テキスト / 画像ファイル名を取得する。

- `__scProbe.textsUnder(rootPath)` → 文字列の配列 (DFS 順)
- `__scProbe.textsUnderDetailed(rootPath)` → `{text, path, center}` の配列
- `__scProbe.imagesUnder(rootPath)` → 画像ファイル名の配列
  (テクスチャのフレーム名、例: `full_screen_button.png`)
- `__scProbe.imagesUnderDetailed(rootPath)` → `{file, key, path, center}` の配列
- ポップアップ UI の「部分木」欄でも同じ取得ができる
- シーケンサの条件: `{if: {textUnder: [rootPath, '部分文字列']}}` /
  `{if: {imageUnder: [rootPath, 'ファイル名']}}` (ファイル名は部分一致可)、
  待機ステップ `{waitTextUnder: [rootPath, '文字列']}` /
  `{waitImageUnder: [rootPath, 'ファイル名']}`。
  textUnder は `[rootPath]` だけでも書け、その場合はテキストの存在判定 /
  存在待ちになる。画面全体の画像の存在は `{if: {image: 'ファイル名'}}`


## Phase 3 (v0.4.0): 汎用シーケンサ

「待つ → tap → 確認」のステップ列（フロー）を実行する汎用エンジン。
tap は実測で通った pointer 列に固定。

```js
__scProbe.run([{ waitButton: 'noticeButton' }, { tap: 'noticeButton' }])
__scProbe.run('noticeDemo')              // 登録フロー (お知らせを開くサンプル)
__scProbe.run(flow, { dryRun: true })    // tap を送らずログだけ
__scProbe.stop()                         // 停止 (パネルの停止ボタン / Esc でも可)
```

### ステップ仕様

| ステップ | 意味 |
|---|---|
| `{tap: 'ボタン名 or id'}` | 出現を待って中心を tap（待った個体そのものを座標で押す）。同名ボタンが複数あるときは `'名前 path:(render-hook root)/…'` で個体を指定できる（tap 実験・waitButton・if の button 条件でも同じ書式） |
| `{tapPath: '(render-hook root)/…'}` | ツリーのパスで指定して tap（無名ボタン用） |
| `{tapImage: 'ファイル名'}` | そのファイル名の画像の 0 番目の中心を tap（出現待ちあり、ファイル名は部分一致可） |
| `{tapText: '文字列'}` | ラベルに文字列を含むボタン、無ければ同文字列のテキストを tap |
| `{tapAt: [x, y]}` | 論理座標 (1136×640 系) を直接 tap |
| `{waitButton: '名前', timeout?: ms}` | ボタン出現まで待つ（既定10秒で timeout 終了） |
| `{waitText: '文字列'}` | テキスト出現まで待つ |
| `{waitTextUnder: [rootPath, '文字列'?]}` | 部分木以下にテキストが現れるまで待つ（文字列を省略すると存在待ち） |
| `{waitImageUnder: [rootPath, 'ファイル名']}` | 部分木以下に画像が現れるまで待つ |
| `{waitPath: '/home'}` | URL パスが部分一致するまで待つ |
| `{waitGone: '名前'}` | ボタンが消えるまで待つ |
| `{waitContext: '画面名'}` | getContext() がその画面名になるまで待つ |
| `{tool: '名前', args?: 任意}` | `__scProbe.tools` に登録した関数を実行 (下記)。Promise は完了待ち、dryRun では実行しない |
| `{sleep: ms}` | 待機（停止リクエストで即中断） |
| `{log: 'メモ'}` | ログ出力 |
| `{if: {button:'名前'} \| {text:'文字列'} \| {textUnder:[rootPath,'文字列'?]} \| {imageUnder:[rootPath,'ファイル名']} \| {image:'ファイル名'} \| {context:'画面名'} \| {hasContext:'画面名'} \| {path:'/x'}, then: [...], else: [...]}` | 条件分岐（その時点の状態で判定） |
| `{repeat: n, do: [...]}` | 繰り返し |

### 安全装置

- 停止: `__scProbe.stop()` / パネルの「停止」/ Esc キー。wait と sleep は即座に中断する
- 上限: 実行ステップ数 `maxSteps`（既定200、`run(flow, {maxSteps})` で変更）
- 各 wait は timeout（既定10秒）で `status: 'timeout'` 終了。未知の画面では
  ボタンが現れない＝タイムアウトで止まるのが基本動作
- 終了レポート: `{status: 'done'|'stopped'|'timeout'|'error', executed, elapsedMs, log}`
- パネルにはフロー JSON のテキストエリア＋「フロー実行」「ドライラン」「停止」
  ボタンがあり、その場で編集して試せる

### 実験の進め方

1. まずパネルの「ドライラン」でフローの到達・分岐を確認する（tap は送られない）
2. 次に無害なボタン（例: `noticeButton` = お知らせポップアップ）だけの
   フローで実実行を確認する。ガシャ・購入・プロデュースの決定など、
   取り消せない操作を含むフローは、1ステップずつ dry-run → 実実行で
   確かめてから通しで流す
3. 反応の証拠: 画面遷移・ポップアップ出現・終了レポートの `status: 'done'`

## トラブルシュート: 特定の画面で buttons=0 になる

考えられる原因は3通りあり、v0.4.1 の診断情報で切り分けられる。
その画面で `__scProbe.snapshot()` を実行し、`diagnostics` と
`candidates`、`scene.path` を確認する（JSON保存して渡してもらえれば解析する）。

1. **その画面の部品が 'tap' を持たない**: 画面によっては `touchend` や
   `select` 等だけの部品がある。→ `diagnostics.eventVocab` に出る。
   v0.4.1 では buttons（strong: tap/pointertap/click＋名前あり）とは別に
   candidates（weak・無名、オーバーレイで黄色破線）として拾うようにした
2. **描画ルートが複数ある**: サブ renderer 等が小さいツリーを最後に描くと、
   従来はそちらを掴んで buttons=0 になった。→ `diagnostics.roots` に出る。
   v0.4.1 では最大ノード数のルートを選ぶよう修正
3. **本当に名前付きボタンが無い画面**: シナリオ画面など全面タップで進む
   画面は buttons=0 が正常。その場合は全面タップ用の大きな candidates か、
   `tapAt` で進める

`diagnostics.excluded` には「タップ系なのに拾えなかったノード」が理由つき
（invisible-chain = 祖先が非表示、zero-bounds = サイズ0）で最大20件入る。

## 注意

- enza 利用規約は「ツール等を使用して情報を取得する行為」やプログラムの
  改変・解析を禁止事項に挙げており、アカウント利用停止の対象になり得る。
  読み取り専用でもリスクはゼロではない。調査が終わったらスクリプトを
  無効化 / 削除すること
- レポート JSON には画面上のテキスト（プロデューサー名など）が含まれる。
  外部に共有する前に中身を確認すること（Muse への提出は想定内）

## 検証状況

- `node --check`: 構文 OK
- `test/probe.test.mjs`: Node の vm 上にモック Pixi ゲーム
  （stage / Text / Sprite / renderer / WebGL canvas）を構築して実行し、
  Q1〜Q5 すべての assert が通過（stage 6ノード・テキスト2件・
  テクスチャ semantic/hashed 分類・URL 変化2件・getContext 素通し確認）
- 実ゲーム（ログイン状態）での動作は未検証。それを確かめるのがこの
  プローブ自体の役割

## 自動バトル雛形: shinycolors-battle.user.js

`__scProbe` の上に載る別スクリプト `window.__scBattle` の**雛形**。
入っているのは骨組みだけ:

- `pollMs` 間隔で `__scProbe.snapshotWithTree()` を取るループ
  (`tick(snap)` が呼ばれる。`snap.tree` でツリーにも触れる。
  戦略はこの中に自分で書く)
- `__scBattle.start()` / `stop()` / `status()` と `maxMinutes` の自動停止
- 画面左下のバッジ (クリックで停止)、Alt+Shift+B で開始/停止、Esc で停止
- `__scProbe` が無い環境では開始せずエラーにする

プローブと両方を Tampermonkey に入れて使う。型定義は sc-battle.d.ts、
骨組みの動作検証は test/battle.test.mjs。

## 変更履歴

- v0.14.0 (2026-11-16): レコーディングの仕様変更。REC の既定を OFF に
  した。記録時は、前の操作 (初回は REC を ON にした時点) からの経過
  時間を {sleep: ms} ステップとして tap ステップの直前に差し込む。
  REC ON→OFF→ON の後の操作は初回扱い (基準は再開時点にリセット)

- v0.13.9 (2026-11-14): `__scProbe.getConsole()` を追加。ゲーム側が
  window.console を書き換えていてログが飲まれる問題への対処で、
  優先順位 (現在の console がネイティブならそれ → 起動時に捕捉した
  console → 非表示 iframe のレルムから取り直した console) で使える
  console を返す。プローブ内部の log 出力もこれ経由にした。
  __scAuto / __scBattle 側は `__scProbe.getConsole().log(...)` で
  同じ取り戻した console を使える

- v0.13.8 (2026-11-14): `__scProbe.evalConditions(conditions, snap?)` を
  追加。条件オブジェクトの配列をまとめて評価し、全て満たされれば true
  (空配列は true)。意味は if の条件 / context 定義の conditions と同じで
  {context} / {hasContext} も使える。例外が出た条件は未達扱い。
  第2引数にスナップショットを渡せばそれで評価し、省略すればその場で
  1枚取る。__scAuto のような自前コントローラから使うための公開 API

- v0.13.7 (2026-11-14): `{tool: '名前', args}` ステップと
  `__scProbe.tools` レジストリを追加。`__scProbe.tools = {名前: 関数}`
  の代入でも `__scProbe.tools.名前 = 関数` の追加でも登録でき、フローから
  `{tool: '名前'}` で実行できる。関数には `{args, snap, step, log}` が
  渡り、Promise を返せば完了まで待つ。未登録・例外は error 終了。
  dryRun では実行しない (ツールの副作用はシーケンサ側で止められないため)

- v0.13.6 (2026-11-13): `__scProbe.snapshotWithTree()` を追加。通常の
  スナップショットにシリアライズ済みツリー `snap.tree` (各ノードは
  path / ctor / name / text / texture / events / bounds / global /
  children を持つ) を含む版。snapshot() は従来どおりツリー無し。
  sc-battle 雛形のループは snapshotWithTree を使うようになった
  (無い場合は snapshot() にフォールバック)

- sc-battle v0.1.0 (2026-11-13): 新規。__scProbe を使う自動バトル
  スクリプト (__scBattle) の雛形。当初は戦略入りの実装を作ったが、
  圭介の指示で骨組みのみ (ループ / start・stop・status / バッジ /
  キーボード停止 / 時間上限) に差し戻した。戦略は tick() に書く

- v0.13.5 (2026-11-13): 条件とステップを3つ拡張。`{textUnder: [path]}`
  (2要素目の文字列を省略) はその下のテキストの存在判定になり、
  waitTextUnder でも同じ形が使える。条件 `{image: 'ファイル名'}`
  (完全一致 or 部分一致) で画面内にその画像があるかを判定でき、
  context 定義の conditions でも使える。ステップ `{tapImage: 'ファイル名'}`
  はその画像の 0 番目 (DFS 順) の中心を、出てくるまで待ってから tap する

- v0.13.4 (2026-11-13): ポップアップ UI のレイアウト変更と画像リスト追加。
  ミラー画面とボタン行 (今すぐ更新 / スナップ保存 / ハイライト解除 /
  REC 切替) を固定表示にし、それ以外の UI (ステータス・リスト・tap 実験・
  部分木・フロー・診断・JSON) はスクロール領域に入れた。リストに
  「images」セクションを追加し、行クリックでその画像の枠をミラー上に
  シアン太枠で表示する (同じ行の再クリック or ハイライト解除で消える)

- v0.13.3 (2026-11-13): スナップショットに `images` を追加。表示中の
  テクスチャ付きノード全てを `{file, key, path, center, bounds}`
  (ファイル名・テクスチャキー・ツリーパス・中心・矩形) で列挙し、
  `counts.images` も追加。normalize.mjs にも同仕様を反映し、
  home.snapshot.json を再生成 (実 /home レポートで images=116、
  buttons/texts の件数は不変)

- v0.13.2 (2026-11-13): 条件に `{hasContext: '画面名'}` を追加。
  `{context}` が「勝者か」なのに対し、こちらは「その定義の
  conditions が true か」で判定する。if でも context 定義内でも
  使え、循環参照は false で打ち切る。モック検証は全通過

- v0.13.1 (2026-11-13): context 定義の conditions 内で
  `{context: '他画面名'}` を参照できるよう正式化。従来実装は再帰評価で
  スタック溢れを例外キャッチで吸収する偶然の動作だったため、二相評価
  (素の画面 → 参照側) に書き換えた。モック検証は全通過

- v0.13.0 (2026-11-13): 画面判定 getContext を追加。`__scProbe.contexts`
  に `{name, conditions, priority}` の定義配列を事前登録し、全条件を
  満たす中で priority 最大のものを現在の画面として返す
  (`getContext()` / `matchContexts()`)。シーケンサに
  `{waitContext: '画面名'}` ステップと `{if: {context: '画面名'}}` 条件を
  追加。ポップアップ状態行にも ctx 表示。モック検証は全通過

- v0.12.0 (2026-11-13): 時間操作系を別スクリプトに分離し、本体から
  撤去 (API は `__scTime`)。部分木取得 `textsUnder` / `imagesUnder`
  (詳細版つき) と条件分岐 `textUnder` / `imageUnder`、
  `waitTextUnder` / `waitImageUnder` ステップを追加。tap 系の対象指定に
  `'名前 path:<パス>'` 形式を追加 (同名ボタンの個体指定)。
  モック検証は本体・時間操作とも全通過

- v0.11.0 (2026-11-13): 時計包摂を document-start の既定に変更。
  実機で watchTree により照準ノード (…/0/0/12/3、横移動のみ
  rangeX≈299) が特定され、フリーズ中は座標が動かず解凍時に先へ
  ジャンプすることから「位置はフレーム時に実時間ソースから計算」
  と確定。全トグル ON でも等速だったため、ゲーム初期化時に
  捕捉されたネイティブ参照（特にトグル式だった Date）が本命と判断。
  Date コンストラクタ差し替えをインストール時点の既定 ON にし、
  performance.now は Performance.prototype 側も差し替える。
  プローブ内部の経過計測は壁時計 (wallNow) に統一し、シーケンサ等は
  従来通り実時間で動く。モック検証は全通過
- v0.10.2 (2026-11-13): メディア時計の列挙と速度変更を追加。
  実機でフリーズ中は描画停止、しかし ×0.1 ではゲージが等速のまま
  6fps 描画だったため、ゲージ位置は未ゲートの実時間ソース駆動と
  判断。残る候補のうち HTML メディア要素（BGM の currentTime 同期）
  を切り分けるため、`frameState().media` に audio/video 要素の
  currentTime 等を載せ、`__scProbe.setMediaRate(x)` とポップアップの
  「メディア速度」で playbackRate を変更可能にした。モック検証追加・全通過
- v0.10.1 (2026-11-13): watchTree を追加。指定ノードの子孫を一括で
  座標ウォッチし、動いたノードのパスと移動量・movedWhileFrozen を返す
  （`__scProbe.watchTree(path, 秒数)`）。実機スナップショットで
  目押しの親ノード `timingGaugeGroup`（(render-hook root)/0/0/12、
  /fesConcert）が特定できたため、その中から動く子を割り出す用。
  モック検証に静止ツリー／移動ノード検出を追加し全て通過
- v0.10.0 (2026-11-13): タイマーゲート。実機で時計3種
  （performance.now / Date / AudioContext.currentTime）とも無変化
  だったため、setTimeout/setInterval そのものを仮想時計に載せ替え。
  フリーズで止まり、スローで仮想ペースで進む（既定 ON、ポップアップ
  と `__scProbe.setTimerGate()` で切替可）。プローブ自身のタイマーは
  ネイティブ版に移行しフリーズ中も実時間で動く。モック検証に
  live 配信・フリーズ保留と解凍発火・ステップ配信・interval 繰り返し
  と clear・スロー時の仮想ペース・ゲート OFF の実時間直通・フリーズ
  中の watchPos サンプリングを追加し全て通過。既存テストも全通過
- v0.9.1 (2026-11-13): スナップショット全文のダウンロードを追加
  （`__scProbe.downloadSnapshot()` / ポップアップの「スナップ保存」。
  ポップアップの JSON 表示は先頭 20000 字までのため、全文共有用）。
  保存ボタンの状態行に perfReads/dateReads も表示
- v0.9.0 (2026-11-13): 実機で perf/Date.now とも無変化だったため、
  診断と範囲拡大。仮想時計の読み取りカウンタ、Date コンストラクタ
  ごとの差し替え（new Date().getTime() 対策）、AudioContext.currentTime
  仮想化トグル、座標サンプリング診断 watchPos を追加。
  モック検証にカウンタ・getTime 停止・Audio 停止・watchPos を追加し全て通過
- v0.8.0 (2026-11-13): 時計仮想化。実ゲーム所見（スローでも目押しの
  照準が実時間で移動）を受け、performance.now() を仮想時計に差し替え
  （既定 ON、フリーズで停止・スローで配信単位の進行）。Date.now() の
  仮想化は任意トグル（既定 OFF）。ポップアップに時計トグル追加。
  モック検証に時計の停止・スロー進行・付け外しの assert を追加し全て通過
- v0.7.1 (2026-11-13): 実ゲームで ticker 速度 ×0.1 が ×1 と無変化だった
  問題の対策。enza は ticker でなく自前ループで render を呼ぶため
  ticker.shared.speed が画面に効いていなかった。速度制御をゲート側の
  間引き配信（配信頻度 × 速度、仮想時刻も配信単位で進行）に移し、
  ticker へは併せて設定する形に変更。モック検証に間引き頻度と
  仮想時刻の assert を追加し全て通過
- v0.7.0 (2026-11-13): rAF ゲートによるフレーム制御。freeze / thaw /
  step(n)（仮想時刻つき、ステップ時は 1/60 秒ずつ進行）、
  PIXI.ticker.shared.speed によるスローモーション、ポップアップに
  フレーム制御欄と状態表示、snapshot への frame 状態の同梱。
  モック検証にゲートの保留・ステップ予算・仮想時刻・cancel・速度設定を
  追加し全て通過
- v0.6.0 (2026-11-13): レコーディング機能。ポップアップのミラーで
  ボタン枠をクリックすると tapPath ステップがフロー JSON に追加され、
  同時に tap が実行される。枠外は tapAt で記録。REC ON/OFF トグル付き
  （OFF 時はハイライトのみ）。モック検証に記録＋実行＋REC OFF を追加
- v0.5.1 (2026-11-13): ユニット編成画面の実データで見つかった3パターンの
  対策。無名でも strong (tap あり) は buttons に昇格し、参照用 id
  （名前 / `tex:<フレーム名>` / `path:<パス>`）を付与（tap・waitButton は
  id でも引ける）。画面の7割以上を覆う全面タップキャッチャは
  backgrounds に分離（tapText の誤爆防止）。同位置・同サイズの重複
  （親 strong 内の weak ヒットエリア）は dedupe。シーケンサに
  `{tapPath}` ステップを追加。normalize.mjs も同仕様
- v0.5.0 (2026-11-13): UI をページ内オーバーレイから window.open の
  ポップアップウィンドウへ移設（ミラー表示＋枠、一覧、tap 実験、
  フロー UI、診断・JSON）。パネルはランチャー化し、overlay API は
  ポップアップ開閉の互換として維持。モック検証にポップアップ開閉を追加
- v0.4.1 (2026-11-13): 「特定の画面で buttons=0」対策。ボタン検出を
  2段化（buttons / candidates）、snapshot に diagnostics
  （描画ルート一覧・イベント語彙・除外理由つきノード）を追加、
  複数ルート時は最大ツリーを選択、オーバーレイに candidates を黄色破線で
  表示、tapText の探索範囲に candidates を追加。normalize.mjs も同仕様に
  そろえた（実 /home レポートで buttons=33 を維持しつつ candidates=12）
- v0.4.0 (2026-11-13): Phase 3。汎用シーケンサを追加
  （tap / tapText / tapAt / waitButton / waitText / waitPath / waitGone /
  sleep / log / if / repeat、停止・maxSteps・timeout・dryRun・終了レポート、
  パネルにフロー編集 UI とサンプルフロー noticeDemo）。
  モック検証に完了 / dry-run / timeout / if・repeat / 実行中停止を追加し全て通過。
  tap 列は実機で pointer が通ったため pointer に固定
- v0.3.0 (2026-11-13): Phase 2。ページ内スナップショット
  （`__scProbe.snapshot()`）、ボタン枠オーバーレイ（緑=名前付き /
  橙=汎用名 / マゼンタ=highlight、1.5秒更新）、手動1回限りの tap 実験
  （pointer / touch / mouse / full の列切替＋送信前後の差分で反応判定）を追加。
  モック検証に snapshot の中心座標・overlay ON/OFF・tap のイベント列と
  座標変換・未知ボタン名のエラーを追加し全て通過
- v0.2.0 (2026-11-13): v0.1.1 の実測結果を受けた stage 捕捉方式の追加。
  実測では PIXI 4.7.0 が `window.PIXI` に露出する一方、stage は
  グローバル走査（612件）で到達できず、代わりにテキストは fillText
  フックで取得できた（チュートリアルのシナリオ文字列、フォントは
  HummingStd-E）。v0.2.0 は `window.PIXI` への代入を defineProperty で
  捕まえて `WebGLRenderer` / `CanvasRenderer` の `render()` をラップし、
  毎フレーム渡される描画ルートそのものを記録する（引数・戻り値は素通し）。
  ダンプは render フックのルートを最優先で使う。メイン canvas は
  1136×640・`preserveDrawingBuffer: true` だったことも実測で確認
- v0.1.1 (2026-11-13): 実ページで踏んだ例外を修正。ページ内の
  cross-origin iframe の Window は名前付きプロパティを読むだけで
  SecurityError になるため、グローバル走査がその `render` プロパティに
  触れて落ちていた。Window 系オブジェクトを走査対象から除外し、
  判定関数をすべて例外耐性に変更。cross-origin 風オブジェクトと
  「読むだけで投げる」オブジェクトを混ぜた回帰テストを追加し通過
