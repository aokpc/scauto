/**
 * sc-step (shinycolors-step.user.js) の型定義。
 * S.T.E.P.編のプロデュース実行本体 (stepState の読み取り + 週間スケジュール /
 * オーディション / 成長の自動実行)。制御ロジックは sc-step 側が持ち、
 * 設定 (config) も sc-auto / sc-wing とは分離している。
 *
 * 使い方 (VSCode):
 *   /// <reference path="./sc-step.d.ts" />
 *   __scStep.start();
 */

/// <reference path="./sc-probe.d.ts" />

/** sc-step の設定 */
interface ScStepConfig {
  /** tick の間隔 (ms) */
  pollMs: number;
  /** 実行時間の上限 (分)。0 で無制限 */
  maxMinutes: number;
  /** sc-auto 起動時の maxMinutes (0 = 自分の maxMinutes) */
  autoMaxMinutes: number;
  /** 特化属性: 1=Vocal / 2=Dance / 3=Visual */
  mode: 1 | 2 | 3;
  /** トラブル率がこれを超えたら休む (%) */
  troubleRest: number;
  /** 体力がこれ以下なら休む (%) */
  staminaRest: number;
  /** オーディションを受ける最低成功率 (%) */
  auditionMinRate: number;
  /** シーズン目標ファン数 (シーズン番号 → ファン数) */
  fanGoal: Record<number, number>;
  auditionFanMin: Record<number, number>;
  /** 成長 pt 合計がこれ以上溜まったら成長画面で割り振る */
  growthThreshold: number;
  /** 成長画面での自動割り振りを行うか */
  allocateGrowth: boolean;
  /** 成長の基準値: 現在値がこれ以上では pt 温存ルールが働く (値・上限の制限ではない) */
  valueTargets: { spec: number; other: number; mental: number };
  /** 基準値以上の属性は、その pt 残量がこれ未満になったら強化をやめる */
  reservePt: number;
}

/** ログ 1 行 */
interface ScStepLogEntry {
  /** "HH:MM:SS" */
  t: string;
  msg: string;
}

/** スケジュール画面の施設 1 件 */
interface ScStepFacility {
  /** スロット番号 (1..6、action_table_action_button_N の N) */
  slot: number;
  /** 'vocalLesson' | 'danceLesson' | 'visualLesson' | 'radioWork' | 'talkWork' | 'magazineWork' */
  name: string | null;
  /** 施設 Lv */
  lv: number | null;
  /** タップ位置 */
  center: ScPoint;
  /** サポートアイドルの enza キャラ番号 */
  supports: number[];
}

/** オーディション/ライブ画面の中央エントリ */
interface ScStepAudition {
  /** ジャンル: 1=Vocal / 2=Dance / 3=Visual */
  genre: number | null;
  /** 有利ジャンル (固定) */
  favorableGenre: number | null;
  /** 成功率 (%) */
  successRate: number | null;
  /** ファン報酬 */
  fansReward: number | null;
  /** 難易度 (difficulty_base_N の N) */
  difficulty: number | null;
  /** ライブかどうか (オーディションでない) */
  isLive: boolean;
  /** 出場条件を満たしていない (ロックされている) */
  locked: boolean;
}

/** 成長画面の割り振り行 1 件 */
interface ScStepGrowthRow {
  /** 'vocal' | 'dance' | 'visual' | 'mental' */
  attr: string;
  /** 上限+10 の行かどうか */
  cap: boolean;
  /** 表示ラベル ('Vocal＋10' など) */
  label: string;
  /** 仮割り振り回数 */
  count: number | null;
  /** コスト [歌唱力, 安定感, 表現力, 集中力, 団結力] (null = 不要) */
  costs: (number | null)[];
  plusCenter: ScPoint | null;
  maxCenter: ScPoint | null;
}

/** 成長画面の状態 */
interface ScStepGrowth {
  /** pt 残高 [歌唱力, 安定感, 表現力, 集中力, 団結力] */
  pts: (number | null)[] | null;
  rows: ScStepGrowthRow[];
  /** 現在ステータス {vocal, dance, visual, mental} */
  stats: Record<string, number | null> | null;
  /** ステータス上限 */
  caps: Record<string, number | null> | null;
}

/** stepState() の読み取り結果 */
interface ScStepSnapshotState {
  /** 'home' | 'schedule' | 'audition' | 'growth' | null (コミュ等) */
  screen: 'home' | 'schedule' | 'audition' | 'growth' | null;
  season: number | null;
  /** 'エントリー' | 'ノービス' | 'ミドル' | 'エキスパート' | 'エキシビション' */
  phase: string | null;
  weeksLeft: number | null;
  fans: number | null;
  /** 体力ゲージ (%) */
  staminaPct: number | null;
  affectionLv: number | null;
  affectionNext: number | null;
  facilities: ScStepFacility[];
  /** 選択中の施設スロット */
  selectedSlot: number | null;
  troubleRate: number | null;
  /** スケジュール画面で読める pt 保有 [歌唱力, 安定感, 表現力, 集中力, 団結力] */
  growthPts: (number | null)[] | null;
  audition: ScStepAudition | null;
  growth: ScStepGrowth | null;
  sp: number | null;
}

/** Step 実行本体 (__scStep.step) */
declare class Step {
  /** 直近 tick の stepState */
  state: ScStepSnapshotState | null;
  /** 休む予定が立っているか */
  restPending: boolean;
  /** tick 本体 */
  tick(snap: ScSnapshot): Promise<boolean>;
}

/** status() の戻り値 */
interface ScStepStatus {
  version: string;
  running: boolean;
  ticks: number;
  elapsedMin: number;
  stopReason: string;
  config: ScStepConfig;
  stepState: ScStepSnapshotState | null;
  log: ScStepLogEntry[];
}

/** __scStep の公開 API */
interface ScStepApi {
  readonly version: string;
  config: ScStepConfig;
  start(opts?: { mode?: number; maxMinutes?: number }): ScStepStatus;
  stop(reason?: string): ScStepStatus;
  status(): ScStepStatus;
  /** 引数なしなら現在の画面を読む */
  stepState(snap?: ScSnapshot | null): ScStepSnapshotState;
  readonly step: Step;
}

declare const __scStep: ScStepApi;

interface Window {
  __scStep?: ScStepApi;
}
