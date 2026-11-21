/**
 * sc-db (shinycolors-db.user.js v0.1.0) の型定義。
 * tool/wikidb/build-js.mjs が tool/wikidb/events.json から生成する
 * イベント選択肢データベース。window.__scDB.events に全イベント分の
 * { type, choices } が入る (イベント名・冒頭・選択肢前は含まれない)。
 *
 * 使い方 (VSCode):
 *   /// <reference path="./sc-db.d.ts" />
 *   __scDB.events
 */

// ------------------------------------------------------------------ 効果

/** vovida3 の効果: ステータス増減 (増えない項目は 0) */
interface ScDBStatEffect {
  vo: number;
  da: number;
  vi: number;
  mental: number;
  sp: number;
}

/** perfect3 の効果: その選択肢を選んだときの判定 */
type ScDBJudgeEffect = 'パーフェクト' | 'グッド' | 'ノーマル';

/** tension3 の効果: テンション変化 (+ = 上昇 / 0 = 変化なし / - = 低下) */
type ScDBTensionEffect = '+' | '0' | '-';

// ------------------------------------------------------------------ 選択肢とイベント

/** 選択肢 1 つ分。effect の形はイベントの type で決まる */
interface ScDBChoice<Effect> {
  /** 選択肢の表示テキスト */
  text: string;
  effect: Effect;
}

/** Vo/Da/Vi 3 択 (アイドルイベント / プロデュースイベント) */
interface ScDBEventVovida3 {
  type: 'vovida3';
  choices: [ScDBChoice<ScDBStatEffect>, ScDBChoice<ScDBStatEffect>, ScDBChoice<ScDBStatEffect>];
}

/** 判定 3 択 (Morningイベント) */
interface ScDBEventPerfect3 {
  type: 'perfect3';
  choices: [ScDBChoice<ScDBJudgeEffect>, ScDBChoice<ScDBJudgeEffect>, ScDBChoice<ScDBJudgeEffect>];
}

/** テンション 3 択 (オーディション前) */
interface ScDBEventTension3 {
  type: 'tension3';
  choices: [ScDBChoice<ScDBTensionEffect>, ScDBChoice<ScDBTensionEffect>, ScDBChoice<ScDBTensionEffect>];
}

/** イベント 1 件分。type で判別できるユニオン */
type ScDBEvent = ScDBEventVovida3 | ScDBEventPerfect3 | ScDBEventTension3;

// ------------------------------------------------------------------ 本体

interface ScDB {
  /** 全カードのイベントを集約したもの (どのカード/アイドル由来かは区別しない) */
  events: ScDBEvent[];
}

declare const __scDB: ScDB;

interface Window {
  __scDB: ScDB;
}

export { ScDB, ScDBChoice, ScDBEvent, ScDBEventPerfect3, ScDBEventTension3, ScDBEventVovida3, ScDBJudgeEffect, ScDBStatEffect, ScDBTensionEffect }