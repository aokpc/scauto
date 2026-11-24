/**
 * sc-battle (shinycolors-battle.user.js v0.1.0 / 雛形) の型定義。
 * __scProbe (sc-probe.d.ts) の上に載る自動バトル用スクリプトの骨組み。
 * 戦略は雛形の tick() に自分で書くため、ここにあるのは土台の API のみ。
 *
 * 使い方 (VSCode):
 *   /// <reference path="./sc-battle.d.ts" />
 *   __scBattle.start();
 */

interface ScBattleConfig {
  /** snapshot を取る間隔 ms */
  pollMs: number;
  /** ハードリミット (分)。過ぎたら自動停止 */
  maxMinutes: number;
  /** 0 = オーディション / 1 = フェス。ツリー path は内部で切り替える */
  gamemode: number;
  /** 審査員の狙い方: auto = 流行ベース / spec = 特化 (従来) / trend1 / trend2 */
  plan: 'auto' | 'spec' | 'trend1' | 'trend2';
  /** 流行順 (1位→3位の属性コード、例 ['da','vo','vi'])。null なら特化狙い */
  trend: string[] | null;
  /**
   * ステータス。札の予測アピール計算用。null なら特化札優先 (従来動作)。
   * オーディションでは P 本人、フェスでは fetchDeck が入れるユニット合計
   * (意味が違うので、絶対値でなく札同士の比較に使う想定)
   */
  stats: { vo: number; da: number; vi: number } | null;
  /** 思い出アピール: la = 増加幅でゲージ満杯になる時だけ撃つ / now = 溜まったら即撃ち (従来) */
  memory: 'la' | 'now';
  /** 手札を1枚ずつタップして詳細 (実倍率・基礎能力・バフ%) を読み、予測アピールに使う */
  cardDetail: boolean;
  /** 開始時に審査員詳細ダイアログから興味値の実数 (現在/最大) を読む */
  judgeDetail: boolean;
}

/** 審査員詳細ダイアログから読んだ興味値の実数 (タイトルから属性も分かる) */
interface ScBattleJudgeInfo {
  /** 現在の興味値 */
  cur: number;
  /** 最大値 (TA ロックは max/2) */
  max: number;
  /** 属性 (1=Vo / 2=Da / 3=Vi)。タイトルから読めなければ null */
  attr: number | null;
}

interface ScBattleLogEntry {
  at: string;
  msg: string;
}

interface ScBattleDeckSkill {
  /**
   * 持ち主。オーディション: 'produce' = P 本人 / 'support' = サポート。
   * フェス: 役割名 (リーダー / ボーカル担当 / センター / ダンス担当 /
   * ビジュアル担当)
   */
  owner: string;
  /** 持ち主の concert_card ファイル名 (キャラ ID は使用中のキャラ依存) */
  card: string;
  /**
   * 属性 (1=Vo / 2=Da / 3=Vi、active_skills/icon の番号)。
   * フェスでアイコンが 10001〜10003 以外 (10018 等) の札は null
   */
  attr: number | null;
  center: { x: number; y: number };
}

/** 一時停止 > スキルタブから取得した使用中キャラとデッキ */
interface ScBattleDeckInfo {
  /**
   * ヘッダー表示値。オーディションでは P 本人のステータス、
   * フェスではユニット合計
   */
  stats: { vo: number; da: number; vi: number } | null;
  /** メンタル (フェスでは自ユニットの値) */
  mental: { cur: number; max: number } | null;
  /** P 本人の concert_card ファイル名 (フェスでは null) */
  produceCard: string | null;
  skills: ScBattleDeckSkill[];
}

interface ScBattleStatus {
  version: string;
  running: boolean;
  /** ループが回った回数 */
  ticks: number;
  elapsedMin: number;
  stopReason: string | null;
  config: ScBattleConfig;
  /** start 時に取得したデッキ (stop でクリア)。未取得なら null */
  deck: ScBattleDeckInfo | null;
  /** start 時に取得した審査員の興味値実数 (審査員インデックス順、stop でクリア) */
  judges: (ScBattleJudgeInfo | null)[] | null;
  /** フェス情報 (gamemode=1 のみ、run1turn のたびに更新) */
  fes: ScBattleFesInfo | null;
  /** フェスの審査員詳細 (gamemode=1 のみ、stop でクリア) */
  fesJudge: (ScBattleFesJudgeDetail | null)[] | null;
  log: ScBattleLogEntry[];
}

/** BattleUtil.state の形 (審査員は番号 1=Vo / 2=Da / 3=Vi) */
interface ScBattleState {
  judge: {
    1: { interesting?: number };
    2: { interesting?: number };
    3: { interesting?: number };
  };
  skills: unknown[];
  /** ゲートを通過したターン数 */
  turn: number;
  seen: Record<string, unknown>;
}

/** 札の詳細 (タップ後に開くパネル) から読んだ実倍率・基礎能力・バフ */
interface ScBattleCardDetail {
  name: string | null;
  multiplier: number;
  base: number;
  buff: number;
  /** 倍率を含む効果文 (全観客/全審査員アピールの判定に使う) */
  effect: string | null;
  /** 詳細パネルの属性アイコンから読んだ属性 (1=Vo / 2=Da / 3=Vi)。無ければ null */
  attr: number | null;
}

/** フェスのコンサート画面から読んだ情報 (fesInfoFromSnap の戻り) */
interface ScBattleFesInfo {
  /** 現在ターン。読めなければ null */
  turn: number | null;
  /** ターン上限。読めなければ null */
  turnLimit: number | null;
  /** 思い出ゲージ (%)。読めなければ null */
  memoryPct: number | null;
  /** 審査員ごとの獲得スター倍率 (審査員順、表示なしは 1) */
  starMult: number[];
  /** ユニット一覧 (表示順)。自ユニットは最後 */
  units: {
    name: string | null;
    stars: number | null;
    mental: { cur: number; max: number } | null;
  }[];
  /** 自ユニットのスター数 */
  myStars: number | null;
  /** 自ユニットのメンタル */
  myMental: { cur: number; max: number } | null;
}

/** フェスの審査員詳細から読んだフェス固有情報 (parseFesJudgeDetail の戻り) */
interface ScBattleFesJudgeDetail {
  /** リアクション (口撃) の説明 */
  reaction: string | null;
  /** 審査員別行動評価の条件 */
  evalRule: string | null;
  /** アピール特別ボーナス (対象に選ぶと得られる) */
  appealBonus: string | null;
  /** 審査員満足ボーナス */
  satisfactionBonus: string | null;
}

/** skill() が手札各札について保持する詳細読みの結果 */
/** 審査員ゲージの幅 (全幅100に対するpx)。スキル選択中のみ preview が付く */
interface ScBattleGaugePreview {
  /** 現在の充填幅 */
  cur: number;
  /** 選択中スキルでアピールした後の合計幅 */
  preview: number;
  /** 増加幅 (preview - cur) */
  increase: number;
}

interface ScBattleCardRead {
  attr: number;
  detail: ScBattleCardDetail;
  /** 選択中に読んだ審査員ゲージの増加幅 (審査員順)。読めなければ null */
  previews: (ScBattleGaugePreview | null)[] | null;
  score: number;
}

/**
 * バトル操作の実装クラス。インスタンスは battleUtil として公開される
 * (window.__battleUtil / __scBattle.battleUtil)。
 */
declare class BattleUtil {
  state: ScBattleState;
  /** 特化属性 (1=Vo / 2=Da / 3=Vi)。sc-auto が config.mode を流し込む */
  mode: number;
  /** 直近のゲート失敗時刻 (ms)。クールダウン判定に使う */
  lastfail: number;
  /** start 時に取得したデッキ (stop でクリア)。未取得なら null */
  deckInfo: ScBattleDeckInfo | null;
  /** start 時に取得した審査員の興味値実数 (審査員インデックス順、stop でクリア) */
  judgeInfo: (ScBattleJudgeInfo | null)[] | null;
  /** フェス情報 (gamemode=1 のみ、run1turn のたびに更新) */
  fesInfo: ScBattleFesInfo | null;
  /** フェスの審査員詳細 (gamemode=1 のみ、stop でクリア) */
  fesJudge: (ScBattleFesJudgeDetail | null)[] | null;
  /** skill() が最後に読んだ札詳細の一覧 */
  cardReads: ScBattleCardRead[] | null;

  run1turn(snap: ScSnapshotWithTree): Promise<void>;
  /**
   * 思い出の増加幅 (gaugePreviews の戻り) から LA で仕留める対象を選ぶ。
   * ゲージが満杯になる在席中の審査員のうち、旧計算方式でのダメージが
   * 最大になる者 (自属性の P ステで近似)。いなければ null
   */
  /** LA 可能な審査員のうち流行順位が最も高い者。trend が読めていなければ null */
  laTrendJudge(judges: number[]): number | null;
  memoryLaJudge(pv: (ScBattleGaugePreview | null)[]): number | null;
  /** スナップショットの trend_order から流行順 (1位→3位の属性コード) を読む。3つ揃わなければ null */
  trendFromSnap(snap: ScSnapshot): string[] | null;
  /** 流行順を読んで config.trend に反映する。読めなければ既存値を残す */
  readTrend(snap?: ScSnapshot): string[] | null;
  planTarget(): number;
  judgePresent(j: number): boolean;
  pickJudge(): number | null;
  tapJudge(snap: ScSnapshotWithTree, force?: number): Promise<void>;
  skill(snap: ScSnapshotWithTree, memPv?: (ScBattleGaugePreview | null)[] | null): Promise<void>;
  parseCardDetail(snap: ScSnapshot): ScBattleCardDetail | null;
  /** 審査員ゲージの現在幅/プレビュー幅を読む。プレビューが無ければ null */
  gaugePreviews(snap: ScSnapshotWithTree): (ScBattleGaugePreview | null)[] | null;
  readCardDetail(iconNode: ScTreeNode): Promise<ScBattleCardDetail | null>;
  parseJudgeDetail(snap: ScSnapshot): ScBattleJudgeInfo | null;
  /** フェスのコンサート画面からターン/思い出ゲージ/スター倍率/ユニット一覧を読む */
  fesInfoFromSnap(snap: ScSnapshot): ScBattleFesInfo | null;
  /** フェスの審査員詳細からボーナス・行動評価・リアクションを読む */
  parseFesJudgeDetail(snap: ScSnapshot): ScBattleFesJudgeDetail | null;
  /** フェス専用の思い出発動判定。撃つなら対象の審査員番号、撃たないなら null */
  fesMemoryTarget(): number | null;
  passiveCutinShown(snap: ScSnapshot): boolean;
  turnDispShown(snap: ScSnapshot): boolean;
  pauseDialogShown(snap: ScSnapshot): boolean;
  overlayBlockingShown(snap: ScSnapshot): boolean;
  waitOverlayEnd(): Promise<ScSnapshotWithTree | null>;
  readJudgeInterests(): Promise<(ScBattleJudgeInfo | null)[] | null>;
  selectionShown(snap: ScSnapshot): boolean;
  waitSelected(): Promise<boolean>;
  waitCardSelected(): Promise<boolean>;
  /** 思い出の詳細テキスト「思い出アピール」が出るまで待つ (選択切替の競合対策) */
  waitMemorySelected(): Promise<boolean>;
  closeJudgeDetail(): Promise<boolean>;
  /** 思い出アピール。撃ったら true、'la' で温存したら false */
  mskill(snap: ScSnapshotWithTree): Promise<boolean>;
  /** 思い出 (ハート) を選択し、選択後 UI を確認する。選択できたら true */
  selectMemory(): Promise<boolean>;
  /** 思い出を選択して増加幅だけを読み、撃たずに返す。選択確認に失敗したら undefined */
  peekMemoryLa(): Promise<(ScBattleGaugePreview | null)[] | null | undefined>;
  /** 思い出アピールを発動する (ハートが選択済みの前提) */
  fireMemory(snap: ScSnapshotWithTree, laTarget?: number): Promise<void>;
  fetchDeck(): Promise<ScBattleDeckInfo | null>;
  /** fetchDeck の1試行分。last=false の失敗は再試行ログになる */
  fetchDeckAttempt(last: boolean): Promise<ScBattleDeckInfo | null>;
  timingGauge(): Promise<void>;
  memoryRoulette(): Promise<boolean>;
}

/** battleUtil インスタンス (window.__battleUtil としても公開) */
declare const battleUtil: BattleUtil;
declare const __battleUtil: BattleUtil;

interface ScBattleApi {
  readonly version: string;
  /** 設定 (直接書き換え可。start の引数でも上書きできる) */
  config: ScBattleConfig;
  /** バトル操作の実装インスタンス */
  battleUtil: BattleUtil;
  /** ループ開始 */
  start(opts?: Partial<ScBattleConfig>): ScBattleStatus;
  /** 停止 */
  stop(reason?: string): ScBattleStatus;
  /** 現在の状態と直近ログ */
  status(): ScBattleStatus;
}

declare const __scBattle: ScBattleApi;

interface Window {
  __scBattle: ScBattleApi;
  __battleUtil: BattleUtil;
}
