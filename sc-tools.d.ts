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

/** claimAllTool の結果 (fes ミッションは仕様上受け取れないため対象外) */
interface ScClaimAllResult {
  presents: number;
  missions: Record<string, number>;
}

/** claimAllTool の引数 (claimAllTool.args の解決済みの形) */
interface ScClaimAllArgs {
  /** ミッションを受け取る (規定値 true) */
  mission?: boolean;
  /** プレゼントを受け取る (規定値 true) */
  present?: boolean;
}
