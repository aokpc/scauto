# scheadless

ヘッドレスのシャニマスを自動操作・管理するための、ローカルサーバーと
クライアントの基礎。サーバーが `../chrome/enza-session.mjs` を子プロセスとして
起動し、その stdin/stdout (JSON Lines) と HTTP の間を仲介する。
cookie の設定は `../chrome/set-cookies.mjs` を子プロセスで実行する。

サーバー/クライアントは Node 標準機能のみ (playwright 等は ../chrome 側が
解決する)。WebUI のビルドにだけ preact / esbuild を使う (`npm install`)。

## WebUI

ブラウザで http://127.0.0.1:8080/ を開くと操作画面が出る
(セッション状態、start/stop、描画 ON/OFF、スクリーンショット表示と
クリックタップ、eval、set-cookies)。UI のソースは web/ (Preact TSX) で、
ビルド成果物が static/ に入る。サーバーは / に static/index.html を、
/static/ 以下に成果物を返す。

BAAS 風のタスク実行も備える:

- **タスク** (左の「タスク」タブ内): `__scProbe.tools` に登録された
  ツールをチェックボックスで選び、「選択タスクを実行」で順次実行する。
  実行はページ側の `window.__scTask` (状態 + ログ) を WebUI が
  ポーリングする方式で、ログは同じタブのタスクログ欄に流れ、結果 JSON
  が完了行に出る。キュー停止は次のタスクへ進まないだけ (実行中の
  ツール自体は止まらない)。`scripts/` にツールを足すと一覧に自動で並ぶ。
- **ツール引数 (args)**: ツール関数に `.args` プロパティ (キー → 型記法
  文字列) があると、その入力フォームがツールの下に表示され、実行時に
  解決済みの値が `ctx.args` で渡る。記法は `"bool"` / `"bool[true]"` /
  `"number"` / `"number[0,slider,0,1,10]"` ([規定値, slider, min, step,
  max]) / `"string"` / `"string[A,select,A,B,C]"` ([規定値, select,
  候補...]) で、`[...]` の先頭が規定値。キーを `SECTION_NAME` の形に
  すると SECTION ごとの枠 (fieldset) に分かれる ("_" 無しは無名枠)。
  bool はトグルボタン、slider はスライダー、select はセレクトで表示する。
  入力値はブラウザの localStorage (`scheadless.toolArgs.v1`) にツール
  ごとに保存され、規定値を上書きする。「規定値に戻す」で保存分を消す。
  例: `claimAll.args = { mission: 'bool[true]', present: 'bool[true]' }`。
- **画面の自動更新**: チェックすると 5 秒ごとに shot を取り直す
  (ライブビュー)。

```
npm run build            # web/ → static/
npm run build -- --watch # 監視ビルド (build.mjs に --watch を渡す)
```

追加の HTTP ルート: GET /api/info (サービス情報 JSON)、
GET /shot.png (その場で撮影したスクリーンショット。セッション ready 時のみ。
中身はドライバの `shotData` で、ファイルは介さず PNG を直接返す。
`?settleMs=` で描画再開後の待ち時間を指定可)。

## HLUI タブ (左タブ)

WebUI の左側はタブバーで、組み込みタブは home (セッション/画面/eval 等、
閉じられない) とタスク (閉じられない) の 2 つ。ゲーム側の `__scHLUI`
(sc-hlui.js、userscript ではなく IIFE で enza-session が自動注入する)
がタブを追加すると、その後ろに並ぶ。

- ゲーム側: `var tab = __scHLUI.Tab('name')` (一意な名前、既存なら
  そのインスタンスを返す)。`tab.writeUi(contents, id?)` /
  `tab.pushUi(contents, id?)` でコンテンツツリーを出し、
  `tab.getValue(id)` / `setValue(id, val)` / `setText(id, str)` /
  `tab.close()` / `tab.state()` (閉じているか) を使う。
- コンテンツ: `{text, tag?, icon?, id?}` / `{input: ラベル, id, spec, disable?}`
  (spec はツール引数と同じ型記法) / `{section: [...], id?}` /
  `{unsafehtml}` / `{table: [[...], ...], id?}` (HLUiTabContent の
  二次元配列。セルは text のみ扱う)。id は HTML の id ではなく
  ツリー内の論理 ID で、section を id 指定で書き換えられる
  (table のセルも id で setText できる)。
- データ受け渡しは WebSocket (`ws://127.0.0.1:8080/api/hlui`) が主経路。
  https のゲームページから ws へ行けるのは、enza-session の起動フラグ
  (`--unsafely-treat-insecure-origin-as-secure` で 127.0.0.1:8080 を
  安全なオリジン扱い + `--allow-running-insecure-content`) による。
  WS が使えない環境では従来の enza-session ブリッジ
  (`__scHluiSend(payload)` → server のタブストア、`{cmd:'hluiDeliver'}`
  → ページ側 `__scHLUI._deliver(payload)`) に、それも無ければ
  `/api/hlui/*` へ fetch でフォールバックする。`/api/hlui/*` の HTTP は
  WebUI ↔ server 間 (WebUI は 3 秒ポーリングでタブ一覧を取り、入力変更を
  POST する。変更は WS 接続中のゲーム側へも即配送される)。WebUI で
  タブを閉じるとゲーム側の `state()` が true になる。
- sc-auto / sc-battle / sc-wing は `__scHLUI` がある時だけ、start で
  `sc-auto` / `sc-battle` / `sc-wing` タブを開き、5 tick おきに状態を出す
  (テキスト行は `tag: 'p'` で出す)。

## WebSocket API (/api/hlui)

WS では HLUI 中継に加えて、enza-session で行っていた API 操作を
直接行える (ページ側は `__scHLUI.api.*` がラッパー):

| メッセージ | 応答 | 内容 |
|---|---|---|
| `{kind:'shot', id?, settleMs?}` | `{kind:'shotResult', id, mime, data, dataUrl}` | ファイルに書かないスクリーンショット (ドライバの `shotData`、PNG base64) |
| `{kind:'cmd', id?, command:{cmd:'status', ...}}` | `{kind:'cmdResult', id, result}` | ドライバコマンドを直接実行 |
| `{kind:'eval', id?, js}` または `{kind:'js', ...}` | `{kind:'evalResult', id, result}` | JS を直接実行 (ドライバの eval) |
| `{kind:'put'/'value'/'close'/'get', name, ...}` | `get` には `{kind:'state', ...}` | HLUI タブの中継 |
| `{kind:'ping'}` | `{kind:'pong'}` | 死活確認 |

## 起動

プロファイルと Chrome バイナリの解決は ../chrome/paths.mjs が env で行うため、
サーバーを起動するシェルで先に export すること
(未 export だと ~/workspace/browser-test にフォールバックする)。

```
export BROWSER_TEST_DIR=/path/to/sandbox   # Mac の例
export CHROME_BIN=/path/to/Chromium        # 任意
node server.mjs                            # 127.0.0.1:8080 (SCHEADLESS_PORT で変更可)
```

## API

| メソッド | パス | 内容 |
|---|---|---|
| GET | / | サービス情報とセッション状態 |
| GET | /status | セッション状態 + ドライバのログ末尾 |
| POST | /session/start | enza-session を起動し ready まで待つ |
| POST | /session/stop | セッション終了 (quit → プロセス終了) |
| POST | /session/cmd | ドライバコマンドをそのまま転送 (body = `{"cmd":"status"}` 等) |
| POST | /cookies | set-cookies を実行 (body = `{"cookies":[...]}`、セッション停止中のみ) |

ドライバコマンドは enza-session のもの (status / snapshot / tapAt / tapText /
tapImage / tapButton / eval / shot / shotData (ファイルに書かず base64 で返す) /
reload / reloadScripts / wait / drawon /
drawoff など)。応答は `{ok, result}` で、result はドライバ応答そのもの。

## クライアント

```
node client.mjs status
node client.mjs start
node client.mjs snap
node client.mjs tap 568 320
node client.mjs tapText 決定
node client.mjs eval 'window.__scProbe.state'
node client.mjs cmd '{"cmd":"status"}'
node client.mjs cookies cook.json
node client.mjs stop
```

サーバー URL は env `SCHEADLESS_URL` (既定 http://127.0.0.1:8080)。

## 注意

- enza-session はイベントログを `DATA_DIR/session.log` に追記する
  (ページの console、ネットワーク失敗/エラー応答、pageerror、
  コマンドエラー、セッション開始/終了マーカー。各行 JSON + 時刻)。
  同じイベントは従来通り stdout にも流れ、server の logTail にも入る。
  コマンド応答そのもの (shotData の base64 等) は記録しない。
- ページの console だけは `DATA_DIR/console.log` にも分けて追記する
  (userscript の blog — [sc-halo] 等 — の追跡用。各行 JSON + 時刻)。
- 認証なし・127.0.0.1 のみ。外部に公開しないこと。
- セッションは単一。同時に2つは起動しない。
- /cookies はプロファイルロックのためセッション停止中のみ実行可 (409 を返す)。
- Mac でプロファイルを手動 Chrome と共有する場合は、Playwright の
  --use-mock-keychain の件 (手動起動時にも同じフラグが必要) に注意。
