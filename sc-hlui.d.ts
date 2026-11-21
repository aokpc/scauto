/**
 * sc-hlui (sc-hlui.js) の型定義。__scHLUI は userscript ではなく素の
 * IIFE で、enza-session が probe の後・battle/auto/tools の前に自動注入
 * する。データ受け渡しは WebSocket (ws://127.0.0.1:8080/api/hlui) が
 * 主経路で、scheadless サーバーが中継して WebUI にタブを表示する
 * (WS が使えない環境では enza-session 経由 (__scHluiSend / _deliver)、
 * それも無ければ /api/hlui/* へ fetch でフォールバック)。https ページ
 * から ws へ行けるのは enza-session の起動フラグによる。
 *
 * 使い方 (VSCode):
 *   /// <reference path="./sc-hlui.d.ts" />
 */

/** テキストノード。tag 省略時は span。icon はテキストの前に img で入る */
interface ScHluiTextContent {
  text: string;
  /** 表示タグ (省略時 'span') */
  tag?: 'span' | 'p' | 'h1' | 'h2' | 'h3';
  /** アイコン画像 URL (前に inline-block で表示、大きさは文字サイズと同じ) */
  icon?: string;
  /** 論理 ID (HTML の id 属性ではない。setText / section 指定に使う) */
  id?: string;
}

/** 入力ノード。spec は ScToolArgsSpec と同じ型記法 (例 'bool[true]') */
interface ScHluiInputContent {
  /** ラベル文字列 */
  input: string;
  /** 論理 ID (getValue / setValue に使う) */
  id: string;
  /** 型記法 (例 'bool[true]' / 'number[0,slider,0,1,10]' / 'string[A,select,A,B,C]') */
  spec: string;
  /** true で無効化 (省略時 false) */
  disable?: boolean;
}

/** セクションノード。中身は writeUi / pushUi の id 指定で差し替えられる */
interface ScHluiSectionContent {
  section: ScHluiTabContent[];
  id?: string;
}

/** 生 HTML ノード (そのまま描画される。自己責任) */
interface ScHluiUnsafeHtmlContent {
  unsafehtml: string;
}

/**
 * テーブルノード。HLUiTabContent の二次元配列 (行 × セル)。
 * セルは text ノードのみ扱う (text 以外は考えない)。
 */
interface ScHluiTableContent {
  table: ScHluiTextContent[][];
  id?: string;
}

type ScHluiTabContent =
  | ScHluiTextContent
  | ScHluiInputContent
  | ScHluiSectionContent
  | ScHluiUnsafeHtmlContent
  | ScHluiTableContent;

/** scheadless WebUI の 1 タブ。name で一意 */
declare class HLUITab {
  readonly name: string;
  content: ScHluiTabContent[];
  values: Record<string, unknown>;
  readonly closed: boolean;
  /**
   * コンテンツを書き換える。id 省略 ('root') はタブ全体、
   * id 指定はその section の中身を置き換える
   */
  writeUi(contents: ScHluiTabContent[], id?: string): boolean;
  /** コンテンツを後ろに追加する (writeUi の append 版) */
  pushUi(contents: ScHluiTabContent[], id?: string): boolean;
  /** id のノードのテキスト (input ならラベル) を差し替える */
  setText(id: string, str: string): boolean;
  /** input の現在値を返す (未設定なら spec の規定値) */
  getValue(id: string): unknown;
  /** input の値を設定する (WebUI にも即反映される) */
  setValue(id: string, val: unknown): void;
  /** タブを閉じる (WebUI から消える) */
  close(): void;
  /** タブが閉じているかを返す */
  state(): boolean;
}

/** server → ページへの配送メッセージ (enza-session の hluiDeliver 経由) */
interface ScHluiDeliver {
  kind: 'value' | 'close' | 'state' | string;
  name: string;
  id?: string;
  value?: unknown;
  exists?: boolean;
  content?: ScHluiTabContent[];
  values?: Record<string, unknown>;
  closed?: boolean;
}

/** WS 経由のサーバー API の結果 (ファイルに書かないスクリーンショット) */
interface ScHluiShotResult {
  /** PNG の base64 */
  data: string;
  /** 'data:image/png;base64,...' */
  dataUrl: string;
  mime: string;
}

/** WS 経由のサーバー API (enza-session で行っていた操作の移行先) */
interface ScHluiApi {
  /** ファイルに書かないスクリーンショット */
  shot(opts?: { settleMs?: number }): Promise<ScHluiShotResult>;
  /** ドライバコマンドを直接実行 (例 {cmd:'status'}) → ドライバ応答 */
  cmd(command: Record<string, unknown>, timeoutMs?: number): Promise<unknown>;
  /** JS を直接実行 (server → enza-session の eval) → 評価結果 */
  eval(js: string, timeoutMs?: number): Promise<unknown>;
}

interface ScHlui {
  version: string;
  /** scheadless サーバーの URL (fetch フォールバック用、既定 'http://127.0.0.1:8080') */
  base: string;
  /** WS が接続中か */
  wsConnected(): boolean;
  /** WS 経由のサーバー API。WS 未接続時は reject する */
  api: ScHluiApi;
  /**
   * name のタブを開く。同じ name のタブが既にあれば (ローカルでも
   * サーバー側でも) 新しく開かず、その HLUITab を返す
   */
  Tab(name: string): HLUITab | null;
  HLUITab: typeof HLUITab;
  /** 開いているタブ名の一覧 */
  tabs(): string[];
  /** server からの配送口 (enza-session が evaluate で呼ぶ) */
  _deliver(msg: ScHluiDeliver): boolean;
}

declare var __scHLUI: ScHlui | undefined;
