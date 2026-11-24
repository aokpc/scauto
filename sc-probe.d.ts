/**
 * sc-probe (shinycolors-pixi-probe.user.js v0.14.0) の型定義。
 *
 * VSCode での使い方:
 * - TypeScript: tsconfig の include にこのファイルを含めるか、
 *   ファイル冒頭に /// <reference path="./sc-probe.d.ts" /> を書く。
 * - JavaScript: 編集する .js ファイルの冒頭に
 *   /// <reference path="./sc-probe.d.ts" /> を書けば、
 *   `__scProbe.` の補完と、フロー / context 定義の型チェックが効く
 *   (型チェック自体は先頭に // @ts-check を付けたとき)。
 *
 * 例:
 *   const flow: ScFlow = [
 *     { waitContext: 'home' },
 *     { tap: 'produceButton' },
 *   ];
 *   await __scProbe.run(flow, { dryRun: true });
 */

// ------------------------------------------------------------------ 基本

/** 論理座標系 (1136×640) の点 */
interface ScPoint {
  x: number;
  y: number;
}

/** 論理座標系の矩形 */
interface ScBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

// ------------------------------------------------------- スナップショット

/** スナップショットのボタン / 候補 (buttons と candidates の要素) */
interface ScSnapButton {
  /** ノード名 (無名なら null) */
  name: string | null;
  /** 参照 id: 名前 → `tex:<フレーム名>` → `path:<ツリーパス>` の順で決まる */
  id: string;
  /** ツリーパス (例: "(render-hook root)/0/0/12") */
  path: string;
  center: ScPoint;
  bounds: ScBounds | null;
  /** 部分木以下のテキスト (ラベル) */
  labels: string[];
  /** テクスチャキー `フレーム名@x,y,wxh` (無ければ null) */
  texture: string | null;
  /** strong = tap/pointertap/click あり、weak = それ以外 */
  tier: 'strong' | 'weak';
  /** 検出根拠のイベント名 ('interactive' を含むことがある) */
  via: string[];
}

/** スナップショットのテキスト要素 */
interface ScSnapText {
  text: string;
  path: string;
  center: ScPoint | null;
  bounds: ScBounds | null;
}

/** スナップショットの画像要素 (テクスチャを持つ表示中ノード全て) */
interface ScSnapImage {
  /** 画像ファイル名 (テクスチャのフレーム名。パス状の名前もある) */
  file: string;
  /** テクスチャキー `フレーム名@x,y,wxh` (無ければ null) */
  key: string | null;
  path: string;
  center: ScPoint | null;
  bounds: ScBounds | null;
}

/** 全面タップキャッチャ (画面の7割以上) の要素 */
interface ScSnapBackground {
  name: string | null;
  path: string;
  bounds: ScBounds;
  tier: 'strong' | 'weak';
}

interface ScSemanticEventNode {
  path: string;
  name: string | null;
  events: string[];
}

interface ScExcludedNode {
  path: string;
  name: string | null;
  events: string[];
  reason: 'invisible-chain' | 'zero-bounds';
}

/** シリアライズ済みツリーのノード (snapshotWithTree の snap.tree) */
interface ScTreeNode {
  path: string;
  ctor: string;
  name?: string;
  x?: number;
  y?: number;
  visible?: boolean;
  renderable?: boolean;
  alpha?: number;
  interactive?: boolean | string;
  events?: string[];
  global?: ScPoint;
  bounds?: ScBounds;
  text?: string;
  texture?: {
    textureCacheIds?: string[];
    label?: string;
    frame?: { x: number; y: number; width: number; height: number };
    base?: {
      textureCacheIds?: string[];
      label?: string;
      src?: string;
    };
    unknown?: boolean;
  };
  spine?: string;
  children?: ScTreeNode[];
}

/** snapshotWithTree() の戻り値: 通常のスナップショット + ツリー */
interface ScSnapshotWithTree extends ScSnapshot {
  tree: ScTreeNode;
}

interface ScSnapshot {
  texts: ScSnapText[];
  images: ScSnapImage[];
  buttons: ScSnapButton[];
  candidates: ScSnapButton[];
  backgrounds: ScSnapBackground[];
  /** 同位置・同サイズで dedupe された件数 */
  dupes: number;
  semanticEvents: ScSemanticEventNode[];
  excluded: ScExcludedNode[];
  tappableUnnamed: number;
  counts: {
    texts: number;
    images: number;
    buttons: number;
    candidates: number;
    backgrounds: number;
    semanticEventNodes: number;
  };
  scene: {
    path: string | null;
    href: string | null;
    capturedAt: string;
    nodes: number;
  };
  coordinate: {
    logical: { width: number; height: number };
    cssRect: { x: number; y: number; width: number; height: number };
    scaleX: number;
    scaleY: number;
  } | null;
  diagnostics: {
    roots: Array<{
      children: number | null;
      nodes: number;
      calls: number;
      lastAt: string | null;
      picked: boolean;
    }>;
    eventVocab: Array<{ name: string; count: number }>;
    excluded: ScExcludedNode[];
  };
}

// ------------------------------------------------------------- tap 実験

type ScTapSeq = 'pointer' | 'touch' | 'mouse' | 'full';

interface ScTapOptions {
  /** イベント列 (シーケンサ内では 'pointer' 固定。既定 'pointer') */
  seq?: ScTapSeq;
  /** タップ後の反応判定までの待ち ms (既定 700) */
  wait?: number;
}

interface ScTapReport {
  target: string;
  seq: ScTapSeq;
  /** 実際に送ったクライアント座標 */
  client: ScPoint;
  hrefBefore: string;
  hrefAfter: string;
  /** 画面が変化したか (判定不能なら null) */
  changed: boolean | null;
  textsAfter: string[];
}

interface ScSwipeOptions {
  /** スワイプにかける時間 ms (既定 350) */
  durationMs?: number;
  /** 移動の分割数 (既定 14) */
  steps?: number;
  /** 終端後の反応判定までの待ち ms (既定 300) */
  wait?: number;
}

interface ScSwipeReport {
  from: ScPoint;
  to: ScPoint;
  durationMs: number;
  steps: number;
  hrefBefore: string;
  hrefAfter: string;
  /** 画面が変化したか (判定不能なら null) */
  changed: boolean | null;
  textsAfter: string[];
}

// ------------------------------------------------------------ シーケンサ

/**
 * 条件オブジェクト (if の条件 / context 定義の conditions で使う)。
 * いずれか1キーだけを持つ。
 */
type ScCondition =
  | { button: string }
  | { text: string }
  /**
   * textUnder は [rootPath] だけでも書け、その場合は部分木下に
   * テキストが1つでも存在すれば true (存在判定)
   */
  | { textUnder: [rootPath: string, substring?: string] }
  | { imageUnder: [rootPath: string, fileName: string] }
  /** そのファイル名 (完全一致 or 部分一致) を持つ画像が画面にあるときに true */
  | { image: string }
  /** その名前が現在の context (勝者) のときに true */
  | { context: string }
  /** その名前の定義の conditions が全て true のときに true (勝者でなくてもよい) */
  | { hasContext: string }
  | { path: string }
  /** いずれか1つが true なら true。hasContext は対象外 (グループ内では満たさないものとして読み飛ばす) */
  | { or: ScCondition[] };

/** 全ステップ共通: 待機系のタイムアウト ms (既定 10000) */
interface ScStepBase {
  timeout?: number;
}

interface ScTapStep extends ScStepBase {
  /** ボタン名 / id / "path:<パス>" / "名前 path:<パス>" */
  tap: string;
}
interface ScTapTextStep extends ScStepBase {
  tapText: string;
}
interface ScTapAtStep {
  tapAt: [x: number, y: number];
}
interface ScTapPathStep extends ScStepBase {
  tapPath: string;
}
interface ScTapImageStep extends ScStepBase {
  /** そのファイル名 (完全一致 or 部分一致) を持つ画像の 0 番目の中心をタップ */
  tapImage: string;
}
interface ScWaitButtonStep extends ScStepBase {
  waitButton: string;
}
interface ScWaitTextStep extends ScStepBase {
  waitText: string;
}
interface ScWaitTextUnderStep extends ScStepBase {
  /** substring を省略するとテキストの存在待ちになる */
  waitTextUnder: [rootPath: string, substring?: string];
}
interface ScWaitImageUnderStep extends ScStepBase {
  waitImageUnder: [rootPath: string, fileName: string];
}
interface ScWaitPathStep extends ScStepBase {
  waitPath: string;
}
interface ScWaitGoneStep extends ScStepBase {
  waitGone: string;
}
interface ScWaitContextStep extends ScStepBase {
  waitContext: string;
}

/** {tool} ステップが __scProbe.tools の関数へ渡す引数 */
interface ScToolContext {
  /** ステップの args (任意の値。省略時は undefined) */
  args: unknown;
  /** 実行時点のスナップショット (取れなければ null) */
  snap: ScSnapshot | null;
  /** 実行中のステップそのもの */
  step: ScToolStep;
  /** 実行ログへ1行追加する */
  log: (msg: string) => void;
}

/**
 * ツール関数の引数宣言 (関数の .args プロパティ)。キー → 型記法文字列。
 * キーを SECTION_NAME の形 (最初の "_" までが SECTION) にすると、
 * scheadless WebUI では SECTION ごとの枠に分かれて表示される。
 * 型記法: "TYPE" または "TYPE[規定値,...]" ([...] の先頭が規定値で、
 * WebUI の入力値は localStorage に保存され規定値を上書きする)。
 *   "bool" / "bool[true]" / "number" / "number[5]" /
 *   "number[0,slider,0,1,10]" ([規定値, slider, min, step, max]) /
 *   "string" / "string[abc]" /
 *   "string[A,select,A,B,C]" ([規定値, select, 候補...])
 */
type ScToolArgsSpec = Record<string, string>;

/**
 * __scProbe.tools に登録するユーザー定義関数。Promise を返せば完了まで待つ。
 * .args プロパティに引数宣言 (ScToolArgsSpec) を付けると、scheadless
 * WebUI が入力フォームを生成し、解決済みの値を ctx.args で渡す。
 */
interface ScToolFn {
  (ctx: ScToolContext): unknown;
  args?: ScToolArgsSpec;
}

interface ScToolStep extends ScStepBase {
  /** __scProbe.tools に登録した関数の名前 */
  tool: string;
  /** 関数へ渡す引数 (ctx.args) */
  args?: unknown;
}
interface ScSleepStep {
  sleep: number;
}
interface ScLogStep {
  log: string;
}
interface ScIfStep {
  if: ScCondition;
  then?: ScStep[];
  else?: ScStep[];
}
interface ScRepeatStep {
  repeat: number;
  do: ScStep[];
}

type ScStep =
  | ScTapStep
  | ScTapTextStep
  | ScTapAtStep
  | ScTapPathStep
  | ScTapImageStep
  | ScWaitButtonStep
  | ScWaitTextStep
  | ScWaitTextUnderStep
  | ScWaitImageUnderStep
  | ScWaitPathStep
  | ScWaitGoneStep
  | ScWaitContextStep
  | ScToolStep
  | ScSleepStep
  | ScLogStep
  | ScIfStep
  | ScRepeatStep;

/** フロー = ステップの配列 */
type ScFlow = ScStep[];

interface ScRunOptions {
  /** true なら tap を送らずログだけ (待ちは実物で待つ) */
  dryRun?: boolean;
  /** 実行ステップ数の上限 (既定 200) */
  maxSteps?: number;
  /** 待機系のポーリング間隔 ms (既定 400) */
  pollMs?: number;
  /** タップ後の静定待ち ms (既定 500) */
  settleMs?: number;
}

interface ScSeqLogEntry {
  at: string;
  msg: string;
}

interface ScRunResult {
  status: 'done' | 'stopped' | 'timeout' | 'error';
  executed: number;
  elapsedMs: number;
  log: ScSeqLogEntry[];
  /** status が 'error' のときだけ */
  error?: string;
}

// --------------------------------------------------------------- context

/** 画面定義 (getContext 用) */
interface ScContextDef {
  name: string;
  /**
   * 全て満たしたらマッチ。空配列は常時マッチ (受け皿用)。
   * {context: '他画面名'} で他の定義を参照できる (二相評価:
   * 参照は「context 参照を含まない定義だけで決まる素の画面」に
   * 対して解決される。自己参照は常に false、チェーンは解決されない)
   */
  conditions: ScCondition[];
  /** 大きい方が勝つ (既定 0) */
  priority?: number;
}

// ------------------------------------------------------------ 部分木取得

interface ScTextUnderEntry {
  text: string;
  path: string;
  center: ScPoint | null;
}

interface ScImageUnderEntry {
  /** 画像ファイル名 (テクスチャのフレーム名) */
  file: string;
  /** テクスチャキー `フレーム名@x,y,wxh` */
  key: string | null;
  path: string;
  center: ScPoint | null;
}

// ----------------------------------------------------------------- 診断

interface ScWatchPosSample {
  tRealMs: number;
  x: number | null;
  y: number | null;
}

interface ScWatchPosReport {
  path: string;
  samples: ScWatchPosSample[];
  moved: boolean;
}

interface ScWatchTreeReport {
  rootPath: string;
  watched: number;
  moved: Array<{ path: string; rangeX: number; rangeY: number }>;
}

/** Phase 0 レポート / ダンプなど、構造が大きい返り値の緩い受け皿 */
type ScLooseObject = Record<string, unknown>;

// ------------------------------------------------------------------- 本体

interface ScProbe {
  readonly version: string;

  // Phase 0/1: 観測
  dump(): ScLooseObject[];
  report(): ScLooseObject;
  download(): ScLooseObject;
  scan(): ScLooseObject;
  snapshot(): ScSnapshot | null;
  /** ツリー (snap.tree) も含むスナップショット。ツリーは大きいので必要なときだけ */
  snapshotWithTree(): ScSnapshotWithTree | null;
  downloadSnapshot(): ScSnapshot | null;

  // tap 実験 (手動)。対象はボタン名 / id / "path:<パス>" /
  // "名前 path:<パス>"、または論理座標 {x, y}
  tap(target: string | ScPoint, opts?: ScTapOptions): Promise<ScTapReport>;

  // スワイプ (手動)。論理座標 from → to をドラッグ移動する
  // (横スクロールのリスト等、ドラッグでスクロールする UI 用)
  swipe(from: ScPoint, to: ScPoint, opts?: ScSwipeOptions): Promise<ScSwipeReport>;

  // シーケンサ
  run(flow: ScFlow | string, opts?: ScRunOptions): Promise<ScRunResult>;
  /** 実行中なら停止を要求し true を返す */
  stop(): boolean;
  /** 登録フロー (名前 → フロー)。代入で追加できる */
  flows: Record<string, ScFlow>;
  /**
   * ユーザー定義ツール (名前 → 関数)。`__scProbe.tools = {...}` の代入でも
   * `__scProbe.tools.名前 = fn` の追加でも登録できる。
   * フローの {tool: '名前', args} ステップから呼ばれる (dryRun では実行しない)
   */
  tools: Record<string, ScToolFn>;

  // 画面判定
  /** 現在の画面名 (マッチなし / 未定義なら null) */
  getContext(): string | null;
  /** マッチしている定義を priority 降順で全部返す */
  matchContexts(): ScContextDef[];
  /** 定義配列を差し替える。登録件数を返す */
  setContexts(list: ScContextDef[]): number;
  /** 画面定義の実体。代入でも push でも差し替えられる */
  contexts: ScContextDef[];
  /**
   * 条件配列をまとめて評価する (全て満たされれば true、空配列は true)。
   * 意味は if の条件 / context 定義の conditions と同じで、
   * {context} / {hasContext} も使える。例外が出た条件は未達扱い。
   * snap を渡せばそのスナップショットで、省略すればその場で1枚取って評価する
   */
  evalConditions(conditions: ScCondition[], snap?: ScSnapshot): boolean;

  /**
   * 使える console を取り戻す。ゲーム側が window.console を書き換えて
   * いる場合に、起動時に捕捉した console か、非表示 iframe のレルムの
   * console を返す。自前スクリプトのログ出力に使うと飲まれない
   */
  getConsole(): Console;

  // 部分木取得
  textsUnder(rootPath: string): string[];
  textsUnderDetailed(rootPath: string): ScTextUnderEntry[];
  imagesUnder(rootPath: string): string[];
  imagesUnderDetailed(rootPath: string): ScImageUnderEntry[];

  // 座標ウォッチ
  watchPos(target: string, seconds?: number): Promise<ScWatchPosReport>;
  watchTree(rootPath: string, seconds?: number): Promise<ScWatchTreeReport>;

  // ポップアップ UI
  overlay(show?: boolean): boolean;
  openUI(): boolean;
  closeUI(): boolean;
  refreshUI(): void;
  /** ミラー座標 (論理座標) でのタップ = レコーディング対象の操作 */
  uiTap(lx: number, ly: number): unknown;
  setRec(on: boolean): boolean;
  /** ポップアップのフロー欄の現在値 (UI が無ければ null) */
  flowText(): string | null;
  highlight(name?: string | null): string | null;

  /** 内部状態 (参照用) */
  state: Record<string, unknown>;
}

declare const __scProbe: ScProbe;

// ------------------------------------------------- 時間操作 (別スクリプト)
// shinycolors-time-control.user.js を有効化したときだけ存在する。

interface ScMediaInfo {
  tag: string | null;
  currentTime: number | null;
  duration: number | null;
  playbackRate: number | null;
  paused: boolean | null;
  loop: boolean | null;
  src: string | null;
}

interface ScFrameState {
  gateInstalled: boolean;
  frozen: boolean;
  stepBudget: number;
  heldCallbacks: number;
  deliveredFrames: number;
  steppedFrames: number;
  heldFrames: number;
  gateSpeed: number;
  throttledFrames: number;
  perfVirtual: boolean;
  dateVirtual: boolean;
  perfReads: number;
  dateReads: number;
  audioVirtual: boolean;
  timerGate: boolean;
  timerHeld: number;
  timerRegs: number;
  timerDelivered: number;
  virtualTimeMs: number;
  tickerSpeed: number | null;
  media: ScMediaInfo[];
}

interface ScClockOptions {
  perf?: boolean;
  date?: boolean;
  audio?: boolean;
}

interface ScTimeControl {
  readonly version: string;
  freeze(): ScFrameState;
  thaw(): ScFrameState;
  step(n: number): ScFrameState;
  setSpeed(x: number): number;
  setClock(opts: ScClockOptions): ScFrameState;
  setTimerGate(on: boolean): boolean;
  setMediaRate(x: number): ScMediaInfo[];
  state(): ScFrameState;
  errors: Array<{ where: string; message: string }>;
}

declare const __scTime: ScTimeControl;

interface Window {
  __scProbe: ScProbe;
  __scTime: ScTimeControl;
}
