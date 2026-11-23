/**
 * sc-wing (shinycolors-wing.user.js) の型定義。
 * __scProbe (sc-probe.d.ts) の上に載る W.I.N.G. プロデュース自動化。
 * sc-auto から分離した: 実行ループ (tick) も config も sc-wing 側で持つ。
 *
 * 使い方 (VSCode):
 *   /// <reference path="./sc-wing.d.ts" />
 *   __scWing.start();
 */

/// <reference path="./sc-probe.d.ts" />

/** コミュ選択肢 1 件 (talkChoices の要素。sc-auto.d.ts の ScTalkChoice と同形) */
interface ScTalkChoice {
  text: string;
  center: ScPoint;
}

interface ScWingConfig {
  /** snapshot を取る間隔 ms */
  pollMs: number;
  /** ハードリミット (分)。過ぎたら自動停止 */
  maxMinutes: number;
  /** sc-auto 起動時の maxMinutes (0 = 自分の maxMinutes) */
  autoMaxMinutes: number;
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
}

interface ScWingLogEntry {
  at: string;
  msg: string;
}

/** sc-wing の内部状態 S */
interface ScWingState {
  running: boolean;
  /** ループ世代 (start/stop で増やし、古いループを終了させる) */
  loopGen: number;
  startedAt: number;
  ticks: number;
  log: ScWingLogEntry[];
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
  /** 選択中の施設名 (詳細パネルの action_table_base_N から判定) */
  selectedFacility: string | null;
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

/**
 * W.I.N.G. プロデュース自動化の実装クラス。
 * インスタンスは __scWing.produce として公開される。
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
  /** 前シーズンの番号 (シーズン替わり時に保持)。前シーズンのノルマと今の値の比較に使う */
  lastSeason: number | null;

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
  /** 前シーズンのノルマに対して今の値が未達の項目の施設名 (mode → mental の順。SP は対象外)。無ければ null */
  lastSeasonUnmetName(st: ScProduceState): string | null;
  /** 行く施設名を決める。約束 > 前シーズン未達 > 必要度 (mode/mental/SP) > サポート数 */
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

interface ScWingStatus {
  version: string;
  running: boolean;
  ticks: number;
  elapsedMin: number;
  stopReason: string | null;
  config: ScWingConfig;
  /** 保持している画面 snap のキー一覧 */
  produceSnaps: string[];
  produceState: ScProduceState | null;
  skillTree: { panels: number; edges: number } | null;
  log: ScWingLogEntry[];
}

interface ScWingApi {
  readonly version: string;
  /** 設定 (直接書き換え可。start の引数でも上書きできる) */
  config: ScWingConfig;
  /** ループ開始 */
  start(opts?: Partial<ScWingConfig>): ScWingStatus;
  /** 停止 */
  stop(reason?: string): ScWingStatus;
  /** 現在の状態と直近ログ */
  status(): ScWingStatus;
  /** プロデュース画面の状態読み取り (Produce.produceState への委譲) */
  produceState(snapOrSnaps?: ScSnapshot | ScSnapshot[] | null): ScProduceState;
  /** プロデュース自動化の実装インスタンス */
  produce: Produce;
}

declare const __scWing: ScWingApi;

interface Window {
  __scWing: ScWingApi;
}
