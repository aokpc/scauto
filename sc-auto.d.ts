/**
 * sc-auto (shinycolors-auto.user.js) の型定義。
 * __scProbe (sc-probe.d.ts) の上に載るセミオート: バトルの開始/終了管理と、
 * 秘密のメモ帳なしの選択肢 DB 引き (TalkDb) を持つ。W.I.N.G. プロデュース
 * 自動化 (Produce) は sc-wing (sc-wing.d.ts) に分離した。一括受取ツールは
 * sc-tools (sc-tools.d.ts) へ移設した。
 *
 * 使い方 (VSCode):
 *   /// <reference path="./sc-auto.d.ts" />
 *   __scAuto.start();
 */

/// <reference path="./sc-wing.d.ts" />

interface ScAutoConfig {
  /** snapshot を取る間隔 ms */
  pollMs: number;
  /** ハードリミット (分)。過ぎたら自動停止 */
  maxMinutes: number;
  /** バトル文脈がこの tick 数だけ連続で外れたら終了とみなす (発動アニメ中の一時的な文脈外れで stop しないため) */
  battleStopMissTicks: number;
  /** プロデュース自動化は sc-wing 側 (ScWingConfig) */
  /** 特化型: 1 vocal / 2 dance / 3 visual (sc-battle と合わせる) */
  mode: number;
  /** 秘密のメモ帳なし: __scDB を引いて選択肢を自動選択する */
  talkDb: boolean;
}

interface ScAutoLogEntry {
  at: string;
  msg: string;
}

/** sc-auto の内部状態 S */
interface ScAutoState {
  running: boolean;
  /** ループ世代 (start/stop で増やし、古いループを終了させる) */
  loopGen: number;
  startedAt: number;
  ticks: number;
  /** バトル文脈が連続で外れた tick 数 (終了判定の遅延用) */
  battleMiss: number;
  log: ScAutoLogEntry[];
  stopReason: string | null;
  /** onTick フック (name → 関数、登録順に実行) */
  tickFns: Map<string, ScTickFn>;
}

/** onTick フック関数。毎 tick、組み込み処理の後に snap と tick 番号を受け取る。Promise を返せば完了を待つ */
type ScTickFn = (snap: ScSnapshot, tick: number) => unknown;

/** コミュ選択肢 1 件 (TalkDb.choices の要素) */
interface ScTalkChoice {
  text: string;
  center: ScPoint;
}

/**
 * 秘密のメモ帳なしで選択肢を選ぶための DB 引き。
 * __scDB (shinycolors-db.user.js) のイベントを選択肢テキスト集合で引く。
 */
declare class TalkDb {
  /** 正規化済み選択肢キー → イベント。遅延構築、__scDB が無ければ null */
  index: Map<string, ScDBEvent> | null;

  /** 比較用にテキストを正規化する (空白除去・全角→半角) */
  norm(s: string): string;
  /** 選択肢テキスト集合のキー (順序に依存しない) */
  key(texts: string[]): string;
  /** インデックスを構築して返す。__scDB が無ければ null */
  events(): Map<string, ScDBEvent> | null;
  /** スナップショットから select_frame の選択肢を取り出す */
  choices(snap: ScSnapshot): ScTalkChoice[];
  /** 方針に従って選ぶ選択肢のインデックス。選べなければ -1 */
  pick(ev: ScDBEvent, choices: ScTalkChoice[]): number;
  /** DB を引いて選択肢をタップする。ヒットしなければ false */
  choose(snap: ScSnapshot): Promise<boolean>;
}

interface ScAutoStatus {
  version: string;
  running: boolean;
  ticks: number;
  elapsedMin: number;
  stopReason: string | null;
  /** 登録中の onTick フック名 (登録順) */
  tickFns: string[];
  config: ScAutoConfig;
  /** 保持している画面 snap のキー一覧 */
  produceSnaps: string[];
  produceState: ScProduceState | null;
  skillTree: { panels: number; edges: number } | null;
  log: ScAutoLogEntry[];
}

interface ScAutoApi {
  readonly version: string;
  /** 設定 (直接書き換え可。start の引数でも上書きできる) */
  config: ScAutoConfig;
  /** ループ開始 */
  start(opts?: Partial<ScAutoConfig>): ScAutoStatus;
  /** 停止 */
  stop(reason?: string): ScAutoStatus;
  /** 現在の状態と直近ログ */
  status(): ScAutoStatus;
  /**
   * 毎 tick 実行する関数を name で登録する。同じ name なら関数を上書きする。
   * fn は (snap, tick 番号) を受け取る。登録できたら true
   */
  onTick(name: string, fn: ScTickFn): boolean;
  /** onTick で登録した関数を name で削除する。削除できたら true */
  offTick(name: string): boolean;
  /** プロデュース画面の状態読み取り (sc-wing の Produce.produceState への委譲。sc-wing が無ければ null) */
  produceState(snapOrSnaps?: ScSnapshot | ScSnapshot[] | null): ScProduceState | null;
  /** プロデュース自動化の実装インスタンス (sc-wing 側。無ければ null) */
  produce: Produce | null;
  /** 選択肢 DB 引きの実装インスタンス */
  talkDb: TalkDb;
}

declare const __scAuto: ScAutoApi;

interface Window {
  __scAuto: ScAutoApi;
}
