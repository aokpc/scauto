// パス解決 (tool/chrome 共通)
// - データ置き場 (プロファイル / Chrome 本体 / snap 等) は env BROWSER_TEST_DIR
//   から読む。未設定なら ~/workspace/browser-test。
// - userscript 類はこのファイルの位置 (tool/chrome) から相対で解決する。
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)); // tool/chrome

/** リポジトリルート (shinycolors-probe) */
export const REPO_ROOT = path.resolve(HERE, '..', '..');

/** データ置き場 (旧 ~/workspace/browser-test) */
export const DATA_DIR = process.env.BROWSER_TEST_DIR
  ? path.resolve(process.env.BROWSER_TEST_DIR)
  : path.join(os.homedir(), 'workspace', 'browser-test');

export const PROFILE_DIR = path.join(DATA_DIR, 'profile');
export const CHROME_BIN = process.env.CHROME_BIN || path.join(DATA_DIR, 'chrome', 'chrome');
export const SNAP_PATH = path.join(DATA_DIR, 'snap.json');
export const SHOT_PATH = path.join(DATA_DIR, 'session-shot.png');
/** enza-session のイベントログ (console / net / pageerror 等) の追記先 */
export const LOG_PATH = path.join(DATA_DIR, 'session.log');
export const CONSOLE_LOG_PATH = path.join(DATA_DIR, 'console.log');
export const cookieBackupPath = (stamp) => path.join(DATA_DIR, `cookies-backup-${stamp}.json`);

export const PROBE_PATH = path.join(REPO_ROOT, 'shinycolors-pixi-probe.user.js');
export const DB_PATH = path.join(REPO_ROOT, 'shinycolors-db.user.js');
export const BATTLE_PATH = path.join(REPO_ROOT, 'shinycolors-battle.user.js');
export const AUTO_PATH = path.join(REPO_ROOT, 'shinycolors-auto.user.js');
export const WING_PATH = path.join(REPO_ROOT, 'shinycolors-wing.user.js');
export const STEP_PATH = path.join(REPO_ROOT, 'shinycolors-step.user.js');
export const FES_PATH = path.join(REPO_ROOT, 'shinycolors-fes.user.js');
export const HALO_PATH = path.join(REPO_ROOT, 'shinycolors-halo.user.js');
export const TOOLS_PATH = path.join(REPO_ROOT, 'shinycolors-tools.user.js');
export const HLUI_PATH = path.join(REPO_ROOT, 'sc-hlui.js');
export const NODRAW_PATH = path.join(HERE, 'nodraw.js');
