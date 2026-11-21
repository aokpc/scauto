# scheadless

ヘッドレスのシャニマスを自動操作・管理するための、ローカルサーバーと
クライアントの基礎。サーバーが `../chrome/enza-session.mjs` を子プロセスとして
起動し、その stdin/stdout (JSON Lines) と HTTP の間を仲介する。
cookie の設定は `../chrome/set-cookies.mjs` を子プロセスで実行する。

サーバー/クライアントは Node 標準機能のみ (playwright 等は ../chrome 側が
解決する)。WebUI のビルドにだけ preact / esbuild を使う (`npm install`)。

## WebUI

ブラウザで http://127.0.0.1:8080/ を開くと操作画面が出る
(セッション状態、start/stop、スクリーンショット表示とクリックタップ、
eval、set-cookies)。UI のソースは web/ (Preact TSX) で、ビルド成果物が
static/ に入る。サーバーは / に static/index.html を、/static/ 以下に
成果物を返す。

```
npm run build            # web/ → static/
npm run build -- --watch # 監視ビルド (build.mjs に --watch を渡す)
```

追加の HTTP ルート: GET /api/info (サービス情報 JSON)、
GET /shot.png (その場で撮影したスクリーンショット。セッション ready 時のみ)。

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
tapImage / tapButton / eval / shot / reload / reloadScripts / wait / drawon /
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

- 認証なし・127.0.0.1 のみ。外部に公開しないこと。
- セッションは単一。同時に2つは起動しない。
- /cookies はプロファイルロックのためセッション停止中のみ実行可 (409 を返す)。
- Mac でプロファイルを手動 Chrome と共有する場合は、Playwright の
  --use-mock-keychain の件 (手動起動時にも同じフラグが必要) に注意。
