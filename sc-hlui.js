// sc-hlui: __scHLUI (sc HeadLess UI) — scheadless WebUI にタブを出すための
// ページ側クライアント。userscript ではなく素の IIFE で、
// tool/chrome/enza-session.mjs が probe の後・battle/auto/tools の前に
// 自動注入する (scheadless のサーバーがセッション起動時に読み込む)。
// tools / auto / battle からは window.__scHLUI 経由で呼ぶ。
//
// 通信: HTTP ではなく enza-session 経由でデータをやり取りする。
//   ページ → server: enza-session が公開した __scHluiSend(payload) を
//     呼ぶと、enza-session → scheadless server へ転送される。
//   server → ページ: server が enza-session に配送を依頼し、
//     __scHLUI._deliver(payload) が evaluate で呼ばれる。
// ブリッジが無い環境 (素の Tampermonkey 等) では従来通り
// scheadless サーバー (既定 http://127.0.0.1:8080) の /api/hlui/* へ
// fetch でフォールバックする。サーバーが落ちている間は同期が止まる
// だけで、ローカルのタブ操作はそのまま動く。
//
// 使い方:
//   var tab = __scHLUI.Tab('my-tool');        // 一意な名前で開く (既存なら再利用)
//   tab.writeUi([
//     { text: '見出し', tag: 'h2' },
//     { section: [{ text: '状態', id: 'status' }], id: 'main' },
//     { input: '有効', id: 'enabled', spec: 'bool[true]' },
//   ]);
//   tab.setText('status', '実行中');
//   if (tab.getValue('enabled')) { /* ... */ }
//   tab.state();                              // WebUI で閉じられたら true
//   tab.close();                              // 自分で閉じる
(function () {
	'use strict';
	var W = (typeof unsafeWindow === 'object') ? unsafeWindow
		: (typeof window !== 'undefined' ? window : globalThis);
	if (W.__scHLUI) return; // 二重注入ガード

	var VERSION = '0.2.0';
	var POLL_MS = 1500;

	// ---- 転送層: enza-session ブリッジ優先、無ければ HTTP fetch
	function bridgeFn() {
		return (typeof W.__scHluiSend === 'function') ? W.__scHluiSend : null;
	}
	// ページ → server へ 1 メッセージ送る。届けば true。
	function sendViaBridge(payload) {
		var fn = bridgeFn();
		if (!fn) return false;
		try {
			var r = fn(payload);
			if (r && typeof r.catch === 'function') r.catch(function () { /* noop */ });
		} catch (e) { /* ブリッジが壊れていたら未送信扱い */ return false; }
		return true;
	}
	function baseUrl() {
		return W.__scHLUI_BASE || W.__scHLUI.base || 'http://127.0.0.1:8080';
	}
	function api(method, path, body) {
		return fetch(baseUrl() + path, {
			method: method,
			headers: body ? { 'content-type': 'application/json' } : undefined,
			body: body ? JSON.stringify(body) : undefined,
		}).then(function (r) {
			return r.json().catch(function () { return { ok: false }; })
				.then(function (j) { return { status: r.status, body: j }; });
		});
	}
	function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

	// input の spec ("bool[true]" 等) から規定値を読む。記法は
	// sc-probe.d.ts の ScToolArgsSpec と同じ。
	function specDefault(spec) {
		var m = /^\s*(\w+)\s*(?:\[([\s\S]*)\])?\s*$/.exec(String(spec || 'string'));
		if (!m) return '';
		var type = m[1].toLowerCase();
		var tokens = m[2] !== undefined ? m[2].split(',').map(function (s) { return s.trim(); }) : [];
		if (type === 'bool') return tokens.length ? (tokens[0] === 'true' || tokens[0] === '1') : false;
		if (type === 'number') return tokens.length && tokens[0] !== '' ? Number(tokens[0]) : 0;
		return tokens.length ? tokens[0] : '';
	}

	// コンテンツツリーから id のノードを探す (section の中も再帰)。
	// id は HTML の id 属性ではなく、このツリー内の論理 ID。
	function findNode(list, id) {
		if (!Array.isArray(list)) return null;
		for (var i = 0; i < list.length; i++) {
			var n = list[i];
			if (!n || typeof n !== 'object') continue;
			if (n.id === id) return n;
			if (Array.isArray(n.section)) {
				var hit = findNode(n.section, id);
				if (hit) return hit;
			}
		}
		return null;
	}

	/** scheadless WebUI の 1 タブ。name で一意 (型は sc-hlui.d.ts)。 */
	class HLUITab {
		/** @param {string} name */
		constructor(name) {
			this.name = name;
			/** @type {Array<object>} */
			this.content = [];
			/** @type {Record<string, unknown>} */
			this.values = {};
			this.closed = false;
			this._synced = false; // サーバーと 1 回でも同期できたら true
			this._pollTimer = null;
			this._putChain = Promise.resolve();
			this._stateWaiters = [];
		}
		_path(suffix) {
			return '/api/hlui/tabs/' + encodeURIComponent(this.name) + (suffix || '');
		}
		// content 全体をサーバーへ送る (直列化して順序を保つ)
		_syncContent() {
			var self = this;
			var content = clone(this.content);
			this._putChain = this._putChain.then(function () {
				if (sendViaBridge({ kind: 'put', name: self.name, content: content })) {
					self._synced = true;
					return null;
				}
				return api('PUT', self._path(), { content: content }).then(function (r) {
					if (r && r.status === 200) self._synced = true;
				});
			}).catch(function () { /* サーバー停止中はローカルだけで動く */ });
			return this._putChain;
		}
		_postValue(id, value) {
			var self = this;
			if (sendViaBridge({ kind: 'value', name: this.name, id: id, value: value })) {
				this._synced = true;
				return Promise.resolve();
			}
			return api('POST', this._path('/values'), { id: id, value: value })
				.then(function (r) { if (r && r.status === 200) self._synced = true; })
				.catch(function () { /* noop */ });
		}
		_startPoll() {
			var self = this;
			if (this._pollTimer) return;
			this._pollTimer = setInterval(function () { self._poll(); }, POLL_MS);
		}
		_stopPoll() {
			if (this._pollTimer) { clearInterval(this._pollTimer); this._pollTimer = null; }
		}
		_poll() {
			if (this.closed) { this._stopPoll(); return; }
			// ブリッジ時は状態要求だけ送り、応答は _deliver 経由で受ける
			if (sendViaBridge({ kind: 'get', name: this.name })) return;
			var self = this;
			api('GET', this._path()).then(function (r) {
				if (r.status === 404) { self._receiveState({ exists: false }); return; }
				if (r.status !== 200 || !r.body.tab) return;
				var t = r.body.tab;
				self._receiveState({ exists: true, values: t.values, closed: !!t.closed });
			}).catch(function () { /* noop */ });
		}
		// サーバー側のタブ状態を取り込む (ブリッジの _deliver と
		// fetch ポーリングの共通処理)。values のマージと closed 検知。
		// ただし _requestState への応答 (waiter あり) は初期問い合わせ
		// 用で、開閉の判断は Tab() 側に任せる (閉じられたタブの残骸を
		// 「今閉じられた」と誤認して開き直せなくなるため)。
		_receiveState(msg) {
			var waiters = this._stateWaiters.splice(0);
			for (var i = 0; i < waiters.length; i++) waiters[i](msg);
			if (this.closed) return;
			if (waiters.length) {
				if (msg && msg.exists && !msg.closed) {
					this._synced = true;
					if (msg.values) Object.assign(this.values, msg.values);
				}
				return;
			}
			if (!msg || !msg.exists) {
				// 同期済みなのにサーバーから消えた = サーバー再起動等。
				// WebUI からも消えているので閉じた扱いにする。
				if (this._synced) { this.closed = true; this._stopPoll(); }
				return;
			}
			this._synced = true;
			if (msg.closed) { this.closed = true; this._stopPoll(); return; }
			// WebUI 側で変更された入力値を取り込む
			if (msg.values) Object.assign(this.values, msg.values);
		}
		// server → ページの値変更 (enza-session の _deliver 経由)
		_receiveValue(id, value) {
			this.values[id] = value;
		}
		// server → ページの「閉じられた」通知 (enza-session の _deliver 経由)
		_receiveClose() {
			if (this.closed) return;
			this.closed = true;
			this._stopPoll();
			if (tabs.get(this.name) === this) tabs.delete(this.name);
		}
		// サーバー側に既存タブがあるか問い合わせる。結果は
		// { exists, content, values, closed } か、応答が無ければ null。
		_requestState() {
			var self = this;
			if (bridgeFn()) {
				return new Promise(function (resolve) {
					var done = false;
					var timer = setTimeout(function () {
						if (done) return;
						done = true;
						resolve(null);
					}, 800);
					self._stateWaiters.push(function (msg) {
						if (done) return;
						done = true;
						clearTimeout(timer);
						resolve(msg || null);
					});
					if (!sendViaBridge({ kind: 'get', name: self.name })) {
						clearTimeout(timer);
						done = true;
						resolve(null);
					}
				});
			}
			return api('GET', this._path()).then(function (r) {
				if (r.status === 404) return { exists: false };
				if (r.status !== 200 || !r.body.tab) return null;
				var t = r.body.tab;
				return { exists: true, content: t.content, values: t.values, closed: !!t.closed };
			}).catch(function () { return null; });
		}
		/**
		 * コンテンツを書き換える。id 省略 ('root') はタブ全体、
		 * id 指定はその section の中身を置き換える。
		 * @param {Array<object>} contents
		 * @param {string} [id]
		 * @returns {boolean} 対象が見つかって書き換えたら true
		 */
		writeUi(contents, id) {
			var target = id || 'root';
			var items = clone(contents) || [];
			if (target === 'root') {
				this.content = items;
			} else {
				var node = findNode(this.content, target);
				if (!node || !Array.isArray(node.section)) return false;
				node.section = items;
			}
			this._syncContent();
			return true;
		}
		/**
		 * コンテンツを後ろに追加する (writeUi の append 版)。
		 * @param {Array<object>} contents
		 * @param {string} [id]
		 * @returns {boolean}
		 */
		pushUi(contents, id) {
			var target = id || 'root';
			var items = clone(contents) || [];
			if (target === 'root') {
				this.content.push.apply(this.content, items);
			} else {
				var node = findNode(this.content, target);
				if (!node || !Array.isArray(node.section)) return false;
				node.section.push.apply(node.section, items);
			}
			this._syncContent();
			return true;
		}
		/**
		 * id のノードのテキストを差し替える (text ノードの text、
		 * input ノードならラベル)。
		 * @param {string} id
		 * @param {string} str
		 * @returns {boolean}
		 */
		setText(id, str) {
			var node = findNode(this.content, id);
			if (!node) return false;
			if (typeof node.text === 'string') node.text = String(str);
			else if (typeof node.input === 'string') node.input = String(str);
			else return false;
			this._syncContent();
			return true;
		}
		/**
		 * input の現在値を返す。未設定なら spec の規定値。
		 * @param {string} id
		 * @returns {unknown}
		 */
		getValue(id) {
			if (Object.prototype.hasOwnProperty.call(this.values, id)) return this.values[id];
			var node = findNode(this.content, id);
			if (node && typeof node.input === 'string') return specDefault(node.spec);
			return undefined;
		}
		/**
		 * input の値を設定する (WebUI にも即反映される)。
		 * @param {string} id
		 * @param {unknown} val
		 */
		setValue(id, val) {
			this.values[id] = val;
			this._postValue(id, val);
		}
		/** タブを閉じる (WebUI から消える)。 */
		close() {
			if (this.closed) return;
			this.closed = true;
			this._stopPoll();
			tabs.delete(this.name);
			if (!sendViaBridge({ kind: 'close', name: this.name })) {
				api('DELETE', this._path()).catch(function () { /* noop */ });
			}
		}
		/**
		 * タブが閉じているかを返す (自分で close() した場合と、
		 * WebUI 側で閉じられて検知した場合の両方)。
		 * @returns {boolean}
		 */
		state() {
			return this.closed;
		}
	}

	/** @type {Map<string, HLUITab>} */
	var tabs = new Map();

	/**
	 * name のタブを開く。同じ name のタブが既にあれば (ローカルでも
	 * サーバー側でも) 新しく開かず、その HLUITab を返す。
	 * @param {string} name 一意なタブ名
	 * @returns {HLUITab | null}
	 */
	function Tab(name) {
		if (typeof name !== 'string' || !name) return null;
		var existing = tabs.get(name);
		if (existing && !existing.closed) return existing;
		var tab = new HLUITab(name);
		tabs.set(name, tab);
		// サーバー側に既存タブがあるか確認し、あれば内容と値を引き継ぐ
		// (開き直さない)。無ければ空タブとして作成する。閉じられた
		// タブが残っていたら、まっさらな内容で開き直す。
		tab._requestState().then(function (state) {
			if (tab.closed) return;
			if (state && state.exists && !state.closed) {
				tab._synced = true;
				if (Array.isArray(state.content) && state.content.length) {
					tab.content = state.content;
				}
				if (state.values) Object.assign(tab.values, state.values);
			} else if (state) {
				tab._syncContent();
			}
			// state === null (応答なし) の場合は既存タブを空で上書きする
			// 危険があるので何も送らない。次の writeUi / ポーリングで同期する。
		});
		tab._startPoll();
		return tab;
	}

	W.__scHLUI = {
		version: VERSION,
		base: 'http://127.0.0.1:8080',
		Tab: Tab,
		HLUITab: HLUITab,
		/** @returns {string[]} 開いているタブ名の一覧 */
		tabs: function () { return Array.from(tabs.keys()); },
		/**
		 * server → ページの配送口 (enza-session の hluiDeliver が呼ぶ)。
		 * @param {{kind: string, name: string, id?: string, value?: unknown,
		 *   exists?: boolean, content?: Array<object>, values?: Record<string, unknown>,
		 *   closed?: boolean}} msg
		 * @returns {boolean} 対象タブがあって処理できたら true
		 */
		_deliver: function (msg) {
			if (!msg || typeof msg.name !== 'string') return false;
			var tab = tabs.get(msg.name);
			if (!tab) return false;
			if (msg.kind === 'value' && typeof msg.id === 'string') {
				tab._receiveValue(msg.id, msg.value);
				return true;
			}
			if (msg.kind === 'close') { tab._receiveClose(); return true; }
			if (msg.kind === 'state') { tab._receiveState(msg); return true; }
			return false;
		},
	};
})();

