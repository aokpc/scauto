// shinycolors-tools.user.js のビルドスクリプト。
//
//   node tool/build-tools.mjs
//
// scripts/ の自動化用 js ファイル (1 ファイル = 1 関数、ファイル名 = 関数名)
// をまとめて shinycolors-tools.user.js を書き出す。生成ファイルは各関数を
// __scProbe.tools に登録する。関数名が "Tool" で終わる場合は、末尾を除いた
// 名前も別名として登録する (例: claimAllTool → tools.claimAllTool と
// tools.claimAll の両方)。
//
// scripts ファイルの約束:
//   - トップレベルに関数名と同名の関数を 1 つ定義する (export 文は書かない)
//   - ヘルパーは関数の中に閉じる (ファイル同士の名前衝突を避ける)
//   - 先頭の /// <reference ...> 行は編集用なので生成時に取り除く
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)); // tool/
const ROOT = path.resolve(HERE, '..');
const SCRIPTS_DIR = path.join(ROOT, 'scripts');
const OUT_PATH = path.join(ROOT, 'shinycolors-tools.user.js');
const VERSION = '0.1.0';

const files = fs.readdirSync(SCRIPTS_DIR)
	.filter((f) => f.endsWith('.js'))
	.sort();
if (!files.length) {
	console.error('scripts/ に .js ファイルがありません: ' + SCRIPTS_DIR);
	process.exit(1);
}

const tools = files.map((file) => {
	const name = file.slice(0, -'.js'.length);
	if (!/^[A-Za-z_$][\w$]*$/.test(name)) {
		console.error('ファイル名が関数名として不正です: ' + file);
		process.exit(1);
	}
	const raw = fs.readFileSync(path.join(SCRIPTS_DIR, file), 'utf8');
	const decl = new RegExp('(^|\\n)\\s*(async\\s+)?function\\s+' + name + '\\s*\\(');
	if (!decl.test(raw)) {
		console.error(file + ': ファイル名と同名の関数 ' + name + ' が見つかりません');
		process.exit(1);
	}
	// 先頭の reference 行 (編集用) は生成ファイル側の reference に置き換える
	const body = raw.replace(/^(\/\/\/ <reference[^\n]*>\n)+/, '').replace(/\s+$/, '');
	return { file, name, body };
});

// "Tool" 接尾辞の別名 (他のツール名と衝突する場合は付けない)
const names = new Set(tools.map((t) => t.name));
for (const t of tools) {
	if (t.name.endsWith('Tool') && t.name.length > 4) {
		const alias = t.name.slice(0, -4);
		if (!names.has(alias)) t.alias = alias;
	}
}

const lines = [];
lines.push('// ==UserScript==');
lines.push('// @name         sc-tools (ShinyColors tools via __scProbe)');
lines.push('// @namespace    local.sc-tools');
lines.push('// @version      ' + VERSION);
lines.push('// @description  scripts/ の自動化関数を __scProbe.tools に登録する');
lines.push('// @match        https://shinycolors.enza.fun/*');
lines.push('// @run-at       document-idle');
lines.push('// @grant        none');
lines.push('// ==/UserScript==');
lines.push('');
lines.push('/// <reference path="./sc-probe.d.ts" />');
lines.push('/// <reference path="./sc-tools.d.ts" />');
lines.push('');
lines.push('/*');
lines.push(' * このファイルは tool/build-tools.mjs で生成されます。直接編集しないこと。');
lines.push(' * 編集は scripts/<関数名>.js 側で行い、`node tool/build-tools.mjs` で再生成する。');
lines.push(' * 収録ツール: ' + tools.map((t) => t.name).join(', '));
lines.push(' */');
lines.push('');
lines.push('(function () {');
lines.push("\t'use strict';");
lines.push('\tif (typeof unsafeWindow === "object") {');
lines.push('\t\tvar window = unsafeWindow;');
lines.push('\t} else {');
lines.push('\t\tvar window = globalThis.window;');
lines.push('\t}');
lines.push("\tconst probe = (typeof __scProbe !== 'undefined') ? __scProbe : window.__scProbe;");
lines.push('\tif (!probe || !probe.tools) return;');
for (const t of tools) {
	lines.push('');
	lines.push('\t// ------------------------------------------------------------ scripts/' + t.file);
	lines.push(t.body);
}
lines.push('');
lines.push('\t// ------------------------------------------------------------ 登録 (__scProbe.tools)');
for (const t of tools) {
	lines.push('\tprobe.tools.' + t.name + ' = ' + t.name + ';');
	if (t.alias) {
		lines.push('\tprobe.tools.' + t.alias + ' = ' + t.name + '; // ' + t.name + ' の別名 (末尾の Tool を除いた名前)');
	}
}
lines.push('})();');
lines.push('');

fs.writeFileSync(OUT_PATH, lines.join('\n'));
for (const t of tools) {
	console.log(t.name + (t.alias ? ' (alias: ' + t.alias + ')' : '') + ' <- scripts/' + t.file);
}
console.log('wrote ' + path.relative(ROOT, OUT_PATH) + ' (' + tools.length + ' tools)');
