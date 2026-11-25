// sc-halo (shinycolors-halo.user.js) の型宣言。
// say "Halo"編のプロデュース実行本体: 週間スケジュール/合同練習/オーディション/
// ライブ/成長の自動実行と、sc-auto の起動 (ensureAuto)。sc-probe の後に読み込む。
// __scHalo.haloState(snap) で現在の画面状態も読める。
/// <reference path="./sc-probe.d.ts" />

interface ScHaloConfig {
  pollMs: number;
  /** 0 = 無制限 */
  maxMinutes: number;
  /** sc-auto 起動時の maxMinutes (0 = 自分の maxMinutes を使う) */
  autoMaxMinutes: number;
  /** 1=Vocal / 2=Dance / 3=Visual (特化属性) */
  mode: 1 | 2 | 3;
  /** トラブル率がこれを超えたら休む (%) */
  troubleRest: number;
  /** オーディションを受ける最低成功率 (%) */
  auditionMinRate: number;
  /** 特化2000 目標 (B) ロジックを使うか */
  spec2000: boolean;
  /** spec2000: 特化属性の目標値 (値・上限とも) */
  specTarget: number;
  /** spec2000: 総合能力強化練習の解放条件 (他ジャンルの目標値) */
  unlockTarget: number;
  /** spec2000: 総合能力強化練習の目標回数 (2〜4)。S2 の集め目安 (28/44/60) と連動 */
  sogoTarget: number;
  /** 通常時の成長割り振りの目標値 (sc-step と同値) */
  valueTargets: { spec: number; other: number; mental: number };
}

interface ScHaloLogEntry {
  t: string;
  msg: string;
}

/** スケジュール画面の施設カード (action_table_action_button_N) */
interface ScHaloFacility {
  slot: number;
  /** vocalLesson / danceLesson / visualLesson / radioWork / talkWork / magazineWork */
  name: string | null;
  lv: number | null;
  center: ScPoint;
  /** 約束の履行対象か (promise_icon_s.png が付いている) */
  promise: boolean;
}

/** 合同練習パネルのカード */
interface ScHaloJointCard {
  /** 強化練習のジャンル 1=Vocal / 2=Dance / 3=Visual (効率相談などは null) */
  genre: number | null;
  name: string | null;
  center: ScPoint;
  /** アドバイス不足ラベルが付いているか */
  shortage: boolean;
  /** カルーセルの中央 (選択中) か */
  isCenter: boolean;
}

/** オーディションタブの中央候補 */
interface ScHaloAudition {
  /** 1=Vocal / 2=Dance / 3=Visual */
  genre: number | null;
  successRate: number | null;
  /** 中央候補カードの中心 (一覧パネルを開くタップ先) */
  center: ScPoint | null;
}

/** オーディション一覧パネルの行 */
interface ScHaloAuditionRow {
  /** バナー画像 (行の同一性) */
  banner: string;
  /** 1=Vocal / 2=Dance / 3=Visual */
  genre: number | null;
  successRate: number | null;
  /** ファン報酬 */
  fans: number | null;
  /** pt 報酬 (左から Vo/Da/Vi/…の順) */
  pts: (number | null)[];
  /** 選択ボタン (表示範囲内のみ。範囲外は null) */
  selectCenter: ScPoint | null;
  /** 選択ボタンの画像位置 (範囲外でも読める。スクロール方向の判定用) */
  selectImgCenter: ScPoint | null;
}

/** ライブ選択画面の行 */
interface ScHaloLiveRow {
  /** 1=Vocal / 2=Dance (Dance+ も 2) / 3=Visual */
  genre: number | null;
  center: ScPoint;
  /** choice frame がこの行に付いているか */
  selected: boolean;
}

/** 成長画面の 1 行 (sc-step と同型) */
interface ScHaloGrowthRow {
  attr: 'vocal' | 'dance' | 'visual' | 'mental';
  /** 上限行かどうか */
  cap: boolean;
  label: string;
  /** 割り振り累計回数 (「N回」) */
  count: number | null;
  /** 成長ptコスト (歌唱力/安定感/表現力/集中力/団結力、null = 不要) */
  costs: (number | null)[];
  plusCenter: ScPoint | null;
  maxCenter: ScPoint | null;
}

interface ScHaloGrowth {
  /** 成長pt [歌唱力, 安定感, 表現力, 集中力, 団結力] */
  pts: number[] | null;
  rows: ScHaloGrowthRow[];
  stats: { vocal: number | null; dance: number | null; visual: number | null; mental: number | null } | null;
  caps: { vocal: number | null; dance: number | null; visual: number | null; mental: number | null } | null;
}

/** haloState() がスナップショットから読む状態 */
interface ScHaloSnapshotState {
  screen: 'home' | 'schedule' | 'growth' | 'jointPractice' | 'audition' | 'liveSelect' | 'liveConfirm' | 'liveDetail' | 'result' | 'ending' | 'invite' | 'teamInfo' | 'teamEdit' | null;
  season: number | null;
  weeksLeft: number | null;
  /** 合宿中か (sixth_season_0X_camp.png) */
  camp: boolean;
  /** ライブ週か (sixth_season_0X_live.png) */
  live: boolean;
  /** 結果画面でのみ読む累計ファン数 */
  fans: number | null;
  /**
   * ヘッダーのアドバイス所持数 (xN ×9、x 昇順)。
   * 並び順とアドバイス種別の対応は未確定 (入手元仮説の検証用)
   */
  advice: number[] | null;
  facilities: ScHaloFacility[];
  /** 選択中スロット (action_table_base_N.png) */
  selectedSlot: number | null;
  troubleRate: number | null;
  /**
   * 約束の履行対象 (履行週のみ)。schedule では施設名、
   * home では 'produceButton' | 'btnRest' (icon_promise_l.png の重なりで判定)
   */
  promise: { target: string; screen: 'home' | 'schedule' } | null;
  /** スケジュール画面に合同練習ボタンがあるか */
  jointAvailable: boolean;
  jointBtnCenter: ScPoint | null;
  /** オーディション/ライブタブが解放されているか */
  auditionUnlocked: boolean;
  jointCards: ScHaloJointCard[];
  /** 合同練習の練習効率 (%)。読めなければ null */
  jointEfficiency: number | null;
  audition: ScHaloAudition | null;
  /** オーディション一覧パネルが開いている場合の行一覧 (閉じていれば null) */
  auditionList: ScHaloAuditionRow[] | null;
  liveRows: ScHaloLiveRow[];
  /** ライブ選択/挑戦確認の挑戦ボタンの中心 (無ければ既定座標) */
  challengeCenter: ScPoint | null;
  /** ライブ詳細ポップアップのキャンセルボタンの中心 */
  cancelCenter: ScPoint | null;
  growth: ScHaloGrowth | null;
  sp: number | null;
  /** 招待画面の候補一覧 (下部のプロフィールアイコン列) */
  inviteCandidates: ScHaloInviteCandidate[];
  /** チーム編集画面の離脱ボタン (memberRemoveButton) の中心。残りメンバー数と一致 */
  removeBtnCenters: ScPoint[];
}

/** 招待画面の候補 1 人分 */
interface ScHaloInviteCandidate {
  /** キャラ番号 (character_profile_footer/NNN.png の NNN) */
  chara: number | null;
  center: ScPoint;
  /** 勧誘済み (produce_invitation_label_invited.png が近傍にある) */
  invited: boolean;
  /** 選択中 (character_profile_select_frame.png が重なっている) */
  selected: boolean;
}

declare class Halo {
  state: ScHaloSnapshotState | null;
  restPending: boolean;
  tick(snap: ScSnapshot): Promise<boolean>;
}

interface ScHaloStartOpts {
  mode?: 1 | 2 | 3;
  maxMinutes?: number;
  spec2000?: boolean;
  sogoTarget?: number;
}

interface ScHaloStatus {
  version: string;
  running: boolean;
  ticks: number;
  elapsedMin: number;
  stopReason: string;
  config: ScHaloConfig;
  haloState: ScHaloSnapshotState | null;
  log: ScHaloLogEntry[];
}

interface ScHaloApi {
  version: string;
  config: ScHaloConfig;
  start(opts?: ScHaloStartOpts): ScHaloStatus;
  stop(reason?: string): ScHaloStatus;
  status(): ScHaloStatus;
  /** 引数なしなら現在の画面から読む */
  haloState(snap?: ScSnapshot): ScHaloSnapshotState;
  halo: Halo;
}

declare const __scHalo: ScHaloApi;

interface Window {
  __scHalo?: ScHaloApi;
}
