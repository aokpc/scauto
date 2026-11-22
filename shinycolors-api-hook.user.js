// ==UserScript==
// @name         ShinyColors API Hook
// @namespace    sc-probe
// @version      0.1.0
// @description  api.shinycolors.enza.fun への暗号化リクエストの平文と復号済みレスポンスを記録する (400 等のエラー時に何を送って何が返ったか読むため)
// @match        https://shinycolors.enza.fun/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/*
 * 仕組み (app バンドルの解析結果に基づく):
 * - ゲームの API クライアントは全リクエストを HTTP 風テキスト
 *   ("METHOD /path HTTP/1.1\r\n" + ヘッダ + JSON 本文) に組み立て、
 *   Emscripten モジュール (request_hash / request_hash-wasm チャンク) の
 *   encodeRequest() で暗号化して API_ROOT へ POST する。
 *   レスポンスは decodeResponse() で復号されてから JSON.parse される。
 *   エラーレスポンス (HTTP 400 等) も本文があれば復号される。
 * - そこで encodeRequest の入力と decodeResponse の出力を記録すれば、
 *   暗号化前/復号後の平文がそのまま読める。
 *
 * 到達方法 (ビルドごとに変わる名前・ID に依存しないよう自動発見する):
 * - webpack チャンク配列 (ランダムな名前の window グローバル) を
 *   document-start 時点のキー集合との差分で検出し、偽チャンクを push して
 *   __webpack_require__ を捕捉する。
 * - モジュール工場のソースに "_encryptRequest" と "x-sessionid" を含むものを
 *   API モジュールと判定し、そのソース内の dynamicLoad 呼び出しから
 *   暗号モジュール (chunkId, moduleId) ペアを抽出する。
 * - 暗号モジュールの定義を工場テーブル (require.m) 上で包み、
 *   初回実行時に差し替えた Emscripten 工場が生成する Module インスタンスの
 *   encodeRequest / decodeResponse を包む
 *   (このビルドのランタイムはモジュールキャッシュを require に公開しない)。
 *
 * 使い方: コンソール等で window.__scApi.entries() を読む。
 *   entry: {seq, at, kind: 'request'|'response'|'http', text?, status?, ...}
 *   'request'  = 暗号化前の平文リクエスト全体
 *   'response' = 復号済みレスポンス JSON 文字列
 *   'http'     = XHR で観測した HTTP ステータス (API は直列キューなので順序で対応)
 * ゲーム側の処理には一切干渉しない (全ラッパーは呼び出しを素通しし、例外は握り潰す)。
 */
(function () {
	'use strict';
	if (window.__scApi) return;

	const VERSION = '0.1.0';
	const MAX_ENTRIES = 200;
	const MAX_TEXT = 20000;

	const entries = [];
	let seq = 0;
	const state = {
		installed: false,
		chunkGlobal: null,
		scannedRequires: 0,
		apiModule: null,
		cryptoModules: [],
		wrappedFactories: [],
		moduleWrapped: false,
		error: null,
	};

	function push(entry) {
		entry.seq = ++seq;
		try { entry.at = new Date().toISOString(); } catch (e) { entry.at = ''; }
		entries.push(entry);
		if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
	}
	function trunc(s) {
		s = String(s);
		return s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) + '…(' + s.length + ' chars)' : s;
	}
	function apiRoot() {
		return (window.primEnv && window.primEnv.API_ROOT) || 'https://api.shinycolors.enza.fun/';
	}

	window.__scApi = {
		version: VERSION,
		state: state,
		entries: function () { return entries.slice(); },
		clear: function () { entries.length = 0; },
		errors: function () {
			return entries.filter(function (e) { return e.kind === 'http' && e.status >= 400; });
		},
	};

	// --- HTTP ステータス観測 (XHR) ---
	try {
		const XHR = window.XMLHttpRequest;
		if (XHR && XHR.prototype) {
			const origOpen = XHR.prototype.open;
			const origSend = XHR.prototype.send;
			XHR.prototype.open = function (method, url) {
				try {
					this.__scApiMethod = String(method);
					this.__scApiUrl = String(url);
				} catch (e) { /* ignore */ }
				return origOpen.apply(this, arguments);
			};
			XHR.prototype.send = function () {
				try {
					const url = this.__scApiUrl;
					if (url && url.indexOf(apiRoot()) === 0) {
						const xhr = this;
						xhr.addEventListener('loadend', function () {
							let bytes = null;
							try {
								if (xhr.response && typeof xhr.response.byteLength === 'number') bytes = xhr.response.byteLength;
								else if (typeof xhr.responseText === 'string') bytes = xhr.responseText.length;
							} catch (e) { /* ignore */ }
							push({ kind: 'http', method: xhr.__scApiMethod || null, status: xhr.status, responseBytes: bytes });
						});
					}
				} catch (e) { /* ignore */ }
				return origSend.apply(this, arguments);
			};
		}
	} catch (e) { /* ignore */ }

	// --- webpack require の捕捉 ---
	function looksLikeChunkArray(arr) {
		for (let i = 0; i < arr.length; i++) {
			const el = arr[i];
			if (Array.isArray(el) && Array.isArray(el[0]) && el[1] && typeof el[1] === 'object') return true;
		}
		return arr.length === 0; // ランタイム生成直後の空配列も候補にする
	}
	function captureRequire(arr, name) {
		const id = 'scApiHook' + Math.floor(Math.random() * 1e9);
		try {
			arr.push([[id], {}, function (req) {
				// ページ内には複数の webpack ランタイムがありうる (enza-platform SDK 等)。
				// API モジュールが見つかった require で初めて確定する。
				try {
					if (install(req)) {
						state.chunkGlobal = name;
						try { state.requireAt = new Date().toISOString(); } catch (e) { /* ignore */ }
					}
				} catch (e) { state.error = String((e && e.message) || e); }
			}]);
		} catch (e) { /* 対象外の配列 */ }
	}
	function install(req) {
		if (state.installed) return true;
		state.scannedRequires++;
		let apiId = null;
		const factories = req.m || {};
		const ids = Object.keys(factories);
		for (let j = 0; j < ids.length; j++) {
			let src0 = null;
			try { src0 = Function.prototype.toString.call(factories[ids[j]]); } catch (e) { /* ignore */ }
			if (src0 && src0.indexOf('_encryptRequest') !== -1 && src0.indexOf('x-sessionid') !== -1) { apiId = ids[j]; break; }
		}
		if (!apiId) return false; // この require は対象外 (プラットフォーム SDK 等)
		state.installed = true;
		state.error = null;
		state.apiModule = apiId;
		let apiSrc = null;
		try { apiSrc = Function.prototype.toString.call(factories[apiId]); } catch (e) { /* ignore */ }
		const pairs = [];
		if (apiSrc) {
			const re = /\.e\((\d+)\)\.then\(\w+\.t\.bind\(\w+,(\d+),23\)\)/g;
			let m;
			while ((m = re.exec(apiSrc)) !== null) pairs.push({ chunk: m[1], module: m[2] });
		}
		state.cryptoModules = pairs;
		// dynamicLoad は WebAssembly 優先 (第2ローダ)。そちらを先に包む。
		const ordered = pairs.length > 1 ? [pairs[1], pairs[0]] : pairs;
		for (let k = 0; k < ordered.length; k++) loadAndWrapFactory(req, ordered[k]);
		if (!pairs.length) state.error = 'crypto module refs not found';
		try { state.wrappedAt = new Date().toISOString(); } catch (e) { /* ignore */ }
		return true;
	}
	function loadAndWrapFactory(req, pair) {
		let ready;
		try { ready = req.e(pair.chunk); } catch (e) { return; }
		Promise.resolve(ready).then(function () {
			try {
				// このビルドのランタイムはモジュールキャッシュを require に公開しない
				// (キャッシュはクロージャ変数)。代わりに工場テーブル req.m 上の
				// モジュール定義を包み、初回実行時に exports を差し替える。
				const factories = req.m || {};
				const orig = factories[pair.module];
				if (typeof orig !== 'function' || orig.__scApiWrapped) return;
				const wrapped = function (module, exports, require) {
					const ret = orig.apply(this, arguments);
					try {
						if (module && typeof module.exports === 'function') {
							module.exports = wrapFactory(module.exports, pair.module);
						}
					} catch (e) { /* ignore */ }
					return ret;
				};
				wrapped.__scApiWrapped = true;
				factories[pair.module] = wrapped;
				state.wrappedFactories.push(pair.module);
			} catch (e) {
				state.error = String((e && e.message) || e);
			}
		}).catch(function () { /* ignore */ });
	}
	function wrapFactory(factory, moduleId) {
		return function () {
			const result = factory.apply(this, arguments);
			if (result && typeof result.then === 'function') {
				return result.then(function (mod) { return wrapModule(mod, moduleId); });
			}
			return wrapModule(result, moduleId);
		};
	}
	function wrapModule(mod, moduleId) {
		try {
			if (mod && typeof mod.encodeRequest === 'function' && !mod.__scApiWrapped) {
				const origEncode = mod.encodeRequest;
				const origDecode = mod.decodeResponse;
				mod.encodeRequest = function (text) {
					try { push({ kind: 'request', module: moduleId, text: trunc(text) }); } catch (e) { /* ignore */ }
					return origEncode.apply(this, arguments);
				};
				if (typeof origDecode === 'function') {
					mod.decodeResponse = function () {
						const out = origDecode.apply(this, arguments);
						try { push({ kind: 'response', module: moduleId, text: trunc(out) }); } catch (e) { /* ignore */ }
						return out;
					};
				}
				mod.__scApiWrapped = true;
				state.moduleWrapped = true;
			}
		} catch (e) { /* ゲームを壊さない */ }
		return mod;
	}

	const baseline = {};
	Object.getOwnPropertyNames(window).forEach(function (k) { baseline[k] = true; });
	const triedArrays = new WeakSet();
	let tries = 0;
	const timer = setInterval(function () {
		tries++;
		if (state.installed || tries > 1200) { // 25ms × 1200 = 30秒で打ち切り
			clearInterval(timer);
			return;
		}
		const names = Object.getOwnPropertyNames(window);
		for (let i = 0; i < names.length; i++) {
			const name = names[i];
			if (baseline[name]) continue;
			baseline[name] = true;
			let val;
			try { val = window[name]; } catch (e) { continue; }
			if (Array.isArray(val) && !triedArrays.has(val) && looksLikeChunkArray(val)) {
				triedArrays.add(val);
				captureRequire(val, name);
			}
		}
	}, 25);
})();
