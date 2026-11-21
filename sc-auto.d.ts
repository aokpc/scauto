/**
 * sc-auto (shinycolors-auto.user.js) の型定義。
 * __scProbe (sc-probe.d.ts) の上に載るセミオート: バトルの開始/終了管理と、
 * W.I.N.G. プロデュース自動化 (Produce)、秘密のメモ帳なしの選択肢 DB 引き
 * (TalkDb)、一括受取ツール (claimAll) を持つ。
 *
 * 使い方 (VSCode):
 *   /// <reference path="./sc-auto.d.ts" />
 *   __scAuto.start();
 */

import type {
  ScBattleApi, ScBattleCardDetail, ScBattleCardRead, ScBattleConfig, ScBattleDeckInfo, ScBattleDeckSkill, ScBattleGaugePreview, ScBattleJudgeInfo, ScBattleLogEntry, ScBattleState, ScBattleStatus
} from "./sc-battle"
import type {
  ScDB, ScDBChoice, ScDBEvent, ScDBEventPerfect3, ScDBEventTension3, ScDBEventVovida3, ScDBJudgeEffect, ScDBStatEffect, ScDBTensionEffect
} from "./sc-db"
import type {
  ScBounds, ScClockOptions, ScCondition, ScContextDef, ScExcludedNode, ScFlow, ScFrameState, ScIfStep, ScImageUnderEntry, ScLogStep, ScLooseObject, ScMediaInfo, ScPoint, ScProbe, ScRepeatStep, ScRunOptions, ScRunResult, ScSemanticEventNode, ScSeqLogEntry, ScSleepStep, ScSnapBackground, ScSnapButton, ScSnapImage, ScSnapText, ScSnapshot, ScSnapshotWithTree, ScStep, ScStepBase, ScTapAtStep, ScTapImageStep, ScTapOptions, ScTapPathStep, ScTapReport, ScTapSeq, ScTapStep, ScTapTextStep, ScTextUnderEntry, ScTimeControl, ScToolContext, ScToolFn, ScToolStep, ScTreeNode, ScWaitButtonStep, ScWaitContextStep, ScWaitGoneStep, ScWaitImageUnderStep, ScWaitPathStep, ScWaitTextStep, ScWaitTextUnderStep, ScWatchPosReport, ScWatchPosSample, ScWatchTreeReport
} from "./sc-probe"

interface ScAutoConfig {
  /** snapshot を取る間隔 ms */
  pollMs: number;
  /** ハードリミット (分)。過ぎたら自動停止 */
  maxMinutes: number;
  /** バトル文脈がこの tick 数だけ連続で外れたら終了とみなす (発動アニメ中の一時的な文脈外れで stop しないため) */
  battleStopMissTicks: number;
  /** プロデュース自動化の有効 / 無効 */
  produce: boolean;
  /** 特化型: 1 vocal / 2 dance / 3 visual (sc-battle と合わせる) */
  mode: number;
  /** season → メンタル目標。これ未満ならラジオ優先 */
  mentalTarget: Record<number, number>;
  /** season → 特化ステータス目標。これ未満なら特化レッスン優先 */
  modeTarget: Record<number, number>;
  /** season → オーディションに行くメンタル下限。これ以下なら行かない */
  auditionMental: Record<number, number>;
  /** SP 目標 (施設判断では現在未使用。config 互換のため残置) */
  spTarget: number;
  /** 特化が流行 1 位の週はオーディションへ */
  audition: boolean;
  /** True End 狙い: auditionPlan の週は条件なしでオーディションへ */
  trueEnd: boolean;
  /** 行くべきオデのリスト (week はシーズン内の週 1..8) */
  auditionPlan: { season: number; week: number }[];
  /** SP が貯まったら振り返りでパネル取得 */
  skill: boolean;
  /** 振り返りに行く SP の目安 */
  skillSp: number;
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
  timer: ReturnType<typeof setInterval> | null;
  /** tick 処理中 (重なり防止) */
  busy: boolean;
  startedAt: number;
  ticks: number;
  /** バトル文脈が連続で外れた tick 数 (終了判定の遅延用) */
  battleMiss: number;
  log: ScAutoLogEntry[];
  stopReason: string | null;
}

/** パラメータパネルから読んだ現在値 (全 6 項目が揃った時だけ入る) */
interface ScProduceStatus {
  vo: number;
  da: number;
  vi: number;
  me: number;
  sp: number;
  fan: number;
}

interface ScFacilitySupport {
  /** サポートキャラ ID (icon_circle/NNN.png の番号) */
  id: number;
  /** 絆ゲージ %。読めなければ null */
  bond: number | null;
}

interface ScFacility {
  slot: number;
  /** vocalLesson / danceLesson / visualLesson / radioWork / talkWork / magazineWork */
  name: string;
  center: ScPoint;
  supports: ScFacilitySupport[];
  /** 約束マーカー (promise_icon_s) が付いているか */
  promise: boolean;
}

interface ScAuditionEntry {
  banner: number;
  level: number;
  condition: string | null;
  recommended: null;
  /** 未開放 (出場条件マスクあり) */
  locked: boolean;
  visible: boolean;
  center: ScPoint;
}

interface ScSkillPanel {
  /** live / passive / limit (アイコンパスから判定) */
  type: string;
  /** アイコンのファイル名。読めなければ null */
  icon: string | null;
  iconId: number;
  cost: number;
  gold: boolean;
  locked: boolean;
  /** 前提を満たし取得可能 (白) */
  white: boolean;
  /** 前提未達で取得不可 (灰) */
  gray: boolean;
  state: 'acquired' | 'ready' | 'blocked';
  /** ツリーのチェーン番号 0..5 */
  group: number;
  /** チェーン内の連番 */
  index: number;
  /** `g<group>:<index>` 形式の ID (取れなければ座標 ID) */
  id: string;
  center: ScPoint;
  onScreen: boolean;
}

interface ScSkillBoard {
  sp: number;
  panels: ScSkillPanel[];
}

interface ScSkillTreeNode {
  id: string;
  group: number;
  index: number;
  type: string;
  iconId: number;
  cost: number;
  gold: boolean;
  locked: boolean;
  state: 'acquired' | 'ready' | 'blocked';
  center: ScPoint;
}

/** スキルボードの依存グラフ (隣接 = 斜め (73,42) + 縦 (0,84) のみ) */
interface ScSkillTree {
  sp: number;
  nodes: ScSkillTreeNode[];
  /** id → 隣接 id の配列 */
  edges: Record<string, string[]>;
}

/** produceState の戻り値。画面ごとに読める項目だけ入り、無い項目は null / [] */
interface ScProduceState {
  season: number | null;
  weeksLeft: number | null;
  idolRank: string | null;
  /** { grade, level } 形式。読めなければ null */
  tension: { grade: string; level: number } | null;
  memoryLevel: number | null;
  memoryNext: number | null;
  /** 流行順 1位→3位の属性コード (例 ['da','vo','vi']) */
  trend: string[] | null;
  /** 決勝期間の種別。produceButton のラベル画像から判定 */
  finals: 'semifinal' | 'final' | null;
  /** 約束の履行対象 (target は施設名 or ボタン名、screen は検出画面) */
  promise: { target: string; screen: 'home' | 'schedule' } | null;
  /** 今シーズンのファンノルマまでの残り */
  headerNumber: number | null;
  fanQuota: number | null;
  fans: number | null;
  /** ノルマまでの残り (fanQuota − 現在のファン数) */
  fansToQuota: number | null;
  status: ScProduceStatus | null;
  /** トラブル率 %。体力ゲージは読まない (方針) */
  troubleRate: number | null;
  facilities: ScFacility[];
  /** icon_notice_balloon.png の有無 (意味は未確定) */
  noticeBalloon: boolean;
  detailBond: number | null;
  auditions: ScAuditionEntry[];
  skillBoard: ScSkillBoard | null;
  screens: string[];
  warnings: string[];
}

/** スキル忘却ダイアログの 1 行 */
interface ScForgetRow {
  center: ScPoint;
  /** 属性 (0=なし / 1=Vo / 2=Da / 3=Vi) */
  attr: number;
  /** メンタルキュアの行か (最優先で忘れる) */
  cure: boolean;
}

/** コミュ選択肢 1 件 (TalkDb.choices の要素) */
interface ScTalkChoice {
  text: string;
  center: ScPoint;
}

/** claimAll ツールの結果 (fes ミッションは仕様上受け取れないため対象外) */
interface ScClaimAllResult {
  presents: number;
  missions: Record<string, number>;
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

/**
 * W.I.N.G. プロデュース自動化の実装クラス。
 * インスタンスは __scAuto.produce として公開される。
 */
declare class Produce {
  static FAN_QUOTA: Record<number, number>;
  static FACILITY_BY_TEXTURE: Record<number, string>;

  /** 立ち寄った 4 画面の最新 snap (produceState のマージ元) */
  snaps: {
    home: ScSnapshot | null;
    schedule: ScSnapshot | null;
    audition: ScSnapshot | null;
    skillboard: ScSnapshot | null;
  };
  /** 直近のマージ済み produceState */
  state: ScProduceState | null;
  /** 最後にプロデュース操作をした tick (連続タップ防止) */
  lastActTick: number;
  /** トラブル率 > 8 を見たのでホームで休む */
  restPending: boolean;
  /** オーディション実施/見送り済みの週キー */
  auditionWeekKey: string | null;
  auditionSwipes: number;
  /** 振り返り訪問済みの週キー */
  skillWeekKey: string | null;
  /** [準]決勝で振り返り済みか (バトル開始でリセット) */
  finalsReflected: boolean;
  /** オデ前の振り返りを実施した週キー */
  auditionSkillWeek: string | null;
  /** スキルボードの依存グラフ (buildSkillTree が保存) */
  skillTree: ScSkillTree | null;
  /** このボード訪問で縮小ボタンを押したか */
  boardZoomed: boolean;
  /** 先週末の state (週替わり時に保持)。ノルマ未達項目の優先判定に使う */
  lastWeek: { season: number | null; status: ScProduceStatus | null } | null;

  /** 画面状態の読み取り。複数 snap のマージ可。例外は投げない */
  produceState(snapOrSnaps?: ScSnapshot | ScSnapshot[] | null): ScProduceState;
  /** produceState の結果から画面種別を判定する */
  classifyScreen(single: ScProduceState): string | null;
  weekKeyOf(st: ScProduceState): string;
  /** シーズン内の週 (1..8)。不明なら null */
  weekInSeason(st: ScProduceState): number | null;
  /** 通算週 (1..32)。不明なら null */
  absWeek(st: ScProduceState): number | null;
  /** True End の計画週か */
  isPlanWeek(st: ScProduceState): boolean;
  findButtonByTex(snap: ScSnapshot, substr: string): ScSnapButton | null;
  /** mode 属性の流行順位 (1..3)。流行が無ければ null */
  trendRankOf(trend: string[] | null, mode: number): number | null;
  /** 先週末にノルマ未達だった項目の施設名 (mode → mental → SP の順)。無ければ null */
  lastWeekUnmetName(): string | null;
  /** 行く施設名を決める。約束 > 先週未達 > サポート数 > 必要度 (mode/mental/SP) */
  decideFacilityName(st: ScProduceState): string | null;
  /** 約束を断る (「いいよ」を含まない選択肢をタップ)。断れたら true */
  declinePromise(snap: ScSnapshot): Promise<boolean>;
  /** 提案テキストの「○週間後」(漢数字 1〜5) を読む。読めなければ null */
  promiseWeeksAhead(snap: ScSnapshot): number | null;
  /** 約束の提案への応答 (計画競合 or トラブル率 > 0 で辞退、それ以外は受諾)。何らかの応答をしたら true */
  promiseAction(snap: ScSnapshot): Promise<boolean>;
  /** 現在 SP (status 優先、無ければボードの SP) */
  knownSp(st: ScProduceState): number | null;
  tick(snap: ScSnapshot): Promise<void>;
  /** 各 *Action は「操作したら true」を返す */
  homeAction(st: ScProduceState): Promise<boolean>;
  scheduleAction(st: ScProduceState, snap: ScSnapshot): Promise<boolean>;
  auditionAction(st: ScProduceState, snap: ScSnapshot): Promise<boolean>;
  /** スキルボードから依存グラフを構築して this.skillTree に保存する */
  buildSkillTree(board: ScSkillBoard): ScSkillTree | null;
  /** 忘却ダイアログの行一覧。ダイアログが無ければ null */
  forgetSkillRows(snap: ScSnapshot): ScForgetRow[] | null;
  skillboardAction(st: ScProduceState, snap: ScSnapshot): Promise<boolean>;
}

interface ScAutoStatus {
  version: string;
  running: boolean;
  ticks: number;
  elapsedMin: number;
  stopReason: string | null;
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
  /** プロデュース画面の状態読み取り (Produce.produceState への委譲) */
  produceState(snapOrSnaps?: ScSnapshot | ScSnapshot[] | null): ScProduceState;
  /** プロデュース自動化の実装インスタンス */
  produce: Produce;
  /** 選択肢 DB 引きの実装インスタンス */
  talkDb: TalkDb;
}

declare const __scAuto: ScAutoApi;

interface Window {
  __scAuto: ScAutoApi;
}

export {
  ScAuditionEntry, ScAutoApi, ScAutoConfig, ScAutoLogEntry, ScAutoState, ScAutoStatus, ScClaimAllResult, ScFacility, ScFacilitySupport, ScForgetRow, ScProduceState, ScProduceStatus, ScSkillBoard, ScSkillPanel, ScSkillTree, ScSkillTreeNode, ScTalkChoice
}