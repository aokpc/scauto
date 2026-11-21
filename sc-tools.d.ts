/**
 * sc-tools (shinycolors-tools.user.js) の型定義。
 * scripts/ の自動化関数を __scProbe.tools に登録する生成スクリプト
 * (tool/build-tools.mjs で shinycolors-tools.user.js を生成)。
 *
 * 使い方 (VSCode):
 *   /// <reference path="./sc-tools.d.ts" />
 */

/** claimAllTool の結果 (fes ミッションは仕様上受け取れないため対象外) */
interface ScClaimAllResult {
  presents: number;
  missions: Record<string, number>;
}
