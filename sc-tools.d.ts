/**
 * sc-tools (shinycolors-tools.user.js) の型定義。
 * scripts/ の自動化関数を __scProbe.tools に登録する生成スクリプト
 * (tool/build-tools.mjs で shinycolors-tools.user.js を生成)。
 *
 * 使い方 (VSCode):
 *   /// <reference path="./sc-tools.d.ts" />
 */

/**
 * ツール関数の引数宣言は関数の .args プロパティに付ける
 * (型 ScToolArgsSpec は sc-probe.d.ts で定義。キー → 型記法文字列で、
 * scheadless WebUI が入力フォームを生成し、実行時は解決済みの値が
 * ctx.args に入る)。
 *   "bool"                 真偽値 (トグルボタン)。規定値なしは false
 *   "bool[true]"           規定値 true
 *   "number"               数値入力。規定値なしは 0
 *   "number[5]"            規定値 5
 *   "number[0,slider,0,1,10]"
 *                          スライダー。規定値 0 / 最小 0 / 刻み 1 / 最大 10
 *                          ([規定値, slider, min, step, max] の順)
 *   "string"               文字列入力。規定値なしは ""
 *   "string[abc]"          規定値 "abc"
 *   "string[A,select,A,B,C]"
 *                          セレクト。規定値 A / 候補 A,B,C
 *                          ([規定値, select, 候補...] の順)
 * キーを SECTION_NAME の形 (最初の "_" までが SECTION、残りが NAME) に
 * すると、WebUI では SECTION ごとの枠 (fieldset) に分かれて表示される。
 * "_" を含まないキーは無名セクション。
 */

/** 解決済みの引数値 (WebUI の規定値 + localStorage 上書き後) */
type ScToolArgValue = boolean | number | string;
type ScToolArgValues = Record<string, ScToolArgValue>;

/** claimAll の結果 (fes ミッションは仕様上受け取れないため対象外) */
interface ScClaimAllResult {
  presents: number;
  missions: Record<string, number>;
}

/** claimAll の引数 (claimAll.args の解決済みの形) */
interface ScClaimAllArgs {
  /** ミッションを受け取る (規定値 true) */
  mission?: boolean;
  /** プレゼントを受け取る (規定値 true) */
  present?: boolean;
}

/** beginnerMission で進めきれなかったミッション 1 件 */
interface ScBeginnerMissionStop {
  /** ミッション番号 (1-25) */
  mission: number;
  /** 止まった画面の scene.path */
  scene: string;
  /**
   * 理由: 'locked' (ロック中) / 'no-button' (詳細にボタンなし) /
   * 'guidance-ended' (ガイダンス終了) / 'no-guidance' (バナーのみで
   * ガイダンスなし) / 'no-banner' / 'stall' (停滞) / 'error' /
   * 'unconfirmed' (達成ポップアップは出たがボード未反映)
   */
  reason: string;
}

/** beginnerMission の結果 */
interface ScBeginnerMissionResult {
  /** 受け取ったミッション番号 */
  claimed: number[];
  /** ガイダンス追従で達成したミッション番号 */
  achieved: number[];
  /** 進めきれなかったミッション */
  stopped: ScBeginnerMissionStop[];
  /** エラーで打ち切った場合の理由 ('error-dialog' / 'no-board') */
  error?: string;
}

/** beginnerMission の引数 (beginnerMission.args の解決済みの形) */
interface ScBeginnerMissionArgs {
  /** 受取可能なミッションを受け取る (規定値 true) */
  claim?: boolean;
  /** ロックされていない未達成ミッションをガイダンス追従で進める (規定値 true) */
  progress?: boolean;
}

/** autoEvolution の結果 */
interface ScAutoEvolutionResult {
  /** 特訓したプロデュースアイドルのカード ID (10 桁) */
  produce: string[];
  /** 特訓したサポートアイドルのカード ID (10 桁) */
  support: string[];
  /** 選択数 0 などで特訓できなかったカード ID */
  skipped: string[];
  /** エラーで打ち切った場合の理由 ('no-route' / 'tab-switch' / 'error-dialog' / 'no-list' / 'evolution-failed') */
  error?: string;
}

/** autoEvolution の引数 (autoEvolution.args の解決済みの形) */
interface ScAutoEvolutionArgs {
  /** プロデュースアイドルを特訓する (規定値 true) */
  produce?: boolean;
  /** サポートアイドルを特訓する (規定値 true) */
  support?: boolean;
}

/** idolRoad の結果 */
interface ScIdolRoadResult {
  /** アイドル (カード ID) ごとの進行段数 */
  advanced: Record<string, number>;
  /** 進行段数の合計 */
  total: number;
  /** エラーで打ち切った場合の理由 ('no-route' / 'error-dialog') */
  error?: string;
}

/** idolRoad の引数 (idolRoad.args の解決済みの形) */
interface ScIdolRoadArgs {
  /** 進行段数の上限 (暴走防止。規定値 400) */
  maxSteps?: number;
}

/** pokerProduce の結果 */
interface ScPokerProduceResult {
  /** 結果画面を通過した回数 */
  weeks: number;
  /** レッスン開始回数 */
  lessons: number;
  /** ステージ開始回数 */
  stages: number;
  /** 自主練ショップ入店回数 */
  shops: number;
  /** 自由行動回数 */
  freeActions: number;
  /** 購入した心得名 */
  bought: string[];
  /** 正常停止の理由 ('produce-end:<path>' / 'maxMinutes') */
  stopped?: string;
  /** エラーで打ち切った場合の理由 */
  error?: string;
}

/** pokerProduce の引数 (pokerProduce.args の解決済みの形) */
interface ScPokerProduceArgs {
  /** 特化ジャンル 1 vocal / 2 dance / 3 visual (規定値 1) */
  mode?: number;
  /** 実行時間の上限・分 (暴走防止。規定値 180) */
  maxMinutes?: number;
}
