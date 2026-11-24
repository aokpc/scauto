/**
 * sc-fes (shinycolors-fes.user.js) の型定義。
 * グレードフェスの自動周回 (fesTop → 難易度選択 → fesReady → 対戦 →
 * 結果 → fesTop を繰り返す)。対戦中と結果画面送りは sc-auto / sc-battle に
 * 任せ、制御ロジックと設定は sc-fes 側が持つ。
 *
 * 使い方 (VSCode):
 *   /// <reference path="./sc-fes.d.ts" />
 *   __scFes.start();
 */

/// <reference path="./sc-probe.d.ts" />

/** 難易度: easy (×0.75) / normal (×1.00) / hard (×1.25) */
type ScFesDifficulty = 'easy' | 'normal' | 'hard';

/** sc-fes の設定 */
interface ScFesConfig {
  /** tick の間隔 (ms) */
  pollMs: number;
  /** 実行時間の上限 (分)。0 で無制限 */
  maxMinutes: number;
  /** sc-auto 起動時の maxMinutes (0 = 自分の maxMinutes) */
  autoMaxMinutes: number;
  /** グレードフェスの難易度 */
  difficulty: ScFesDifficulty;
  /** 周回数の上限。0 = フェス参加権が尽きるまで */
  maxLoops: number;
  /** 周回中に sc-auto へ設定する battle 停止判定の猶予 (tick 数) */
  battleStopMissTicks: number;
}

/** ログ 1 行 */
interface ScFesLogEntry {
  /** "HH:MM:SS" */
  t: string;
  msg: string;
}

/** fesState が返す画面状態 */
interface ScFesSnapshotState {
  /** URL パス (snap.scene.path) */
  path: string | null;
  /** 'top' | 'menu' | 'difficulty' | 'ready' | 'battle' | 'other' */
  screen: 'top' | 'menu' | 'difficulty' | 'ready' | 'battle' | 'other';
  /** フェス参加権の残り (N/20 の N)。読めなければ null */
  tickets: number | null;
  /** 現在のスコア (pt)。読めなければ null */
  score: number | null;
  /** 「進行中のフェスがあります」ダイアログが出ているか */
  inProgress: boolean;
}

/** 実行状態 (内部) */
interface ScFesState {
  running: boolean;
  loopGen: number;
  startedAt: number;
  ticks: number;
  log: ScFesLogEntry[];
  stopReason: string;
  prevMissTicks: number | null;
}

declare class Fes {
  state: ScFesSnapshotState | null;
  inMatch: boolean;
  loops: number;
  cool: number;
  wantStop: string;
  tick(snap: ScSnapshot): Promise<void>;
}

/** status() の戻り */
interface ScFesStatus {
  version: string;
  running: boolean;
  ticks: number;
  elapsedMin: number;
  stopReason: string;
  config: ScFesConfig;
  fesState: ScFesSnapshotState | null;
  loops: number;
  log: ScFesLogEntry[];
}

/** start() の引数 */
interface ScFesStartOpts {
  difficulty?: ScFesDifficulty;
  maxLoops?: number;
  maxMinutes?: number;
}

interface ScFesApi {
  version: string;
  config: ScFesConfig;
  start(opts?: ScFesStartOpts): ScFesStatus;
  stop(reason?: string): ScFesStatus;
  status(): ScFesStatus;
  fesState(snap?: ScSnapshot): ScFesSnapshotState;
  fes: Fes;
}

declare const __scFes: ScFesApi;
