// sc-hlui: __scHLUI (sc HeadLess UI) — scheadless WebUI にタブを出すための
// ページ側クライアント。userscript ではなく素の IIFE で、
// tool/chrome/enza-session.mjs が probe の後・battle/auto/tools の前に
// 自動注入する (scheadless のサーバーがセッション起動時に読み込む)。
// tools / auto / battle からは window.__scHLUI 経由で呼ぶ。
//
// 通信: scheadless サーバー (既定 http://127.0.0.1:8080) の
// /api/hlui/* を中継し、WebUI がタブを表示する。サーバーが落ちている
// 間は同期が止まるだけで、ローカルのタブ操作はそのまま動く。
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

	var VERSION = '0.1.0';
	var POLL_MS = 1500;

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
		}
		_path(suffix) {
			return '/api/hlui/tabs/' + encodeURIComponent(this.name) + (suffix || '');
		}
		// content 全体をサーバーへ送る (直列化して順序を保つ)
		_syncContent() {
			var self = this;
			var content = clone(this.content);
			this._putChain = this._putChain.then(function () {
				return api('PUT', self._path(), { content: content });
			}).then(function (r) {
				if (r && r.status === 200) self._synced = true;
			}).catch(function () { /* サーバー停止中はローカルだけで動く */ });
			return this._putChain;
		}
		_postValue(id, value) {
			var self = this;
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
			var self = this;
			if (this.closed) { this._stopPoll(); return; }
			api('GET', this._path()).then(function (r) {
				if (self.closed) return;
				if (r.status === 404) {
					// 同期済みなのにサーバーから消えた = サーバー再起動等。
					// WebUI からも消えているので閉じた扱いにする。
					if (self._synced) { self.closed = true; self._stopPoll(); }
					return;
				}
				if (r.status !== 200 || !r.body.tab) return;
				self._synced = true;
				var t = r.body.tab;
				if (t.closed) { self.closed = true; self._stopPoll(); return; }
				// WebUI 側で変更された入力値を取り込む
				if (t.values) Object.assign(self.values, t.values);
			}).catch(function () { /* noop */ });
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
			api('DELETE', this._path()).catch(function () { /* noop */ });
		}
		/**
		 * タブが閉じているかを返す (自分で close() した場合と、
		 * WebUI 側で閉じられてポーリングで検知した場合の両方)。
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
		api('GET', tab._path()).then(function (r) {
			if (tab.closed) return;
			if (r.status === 200 && r.body.tab && !r.body.tab.closed) {
				tab._synced = true;
				if (Array.isArray(r.body.tab.content) && r.body.tab.content.length) {
					tab.content = r.body.tab.content;
				}
				if (r.body.tab.values) Object.assign(tab.values, r.body.tab.values);
			} else {
				tab._syncContent();
			}
		}).catch(function () { tab._syncContent(); });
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
	};
})();
