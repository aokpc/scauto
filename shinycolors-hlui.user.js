// ==UserScript==
// @name         sc-hlui (ShinyColors __scHLUI Tab client)
// @namespace    local.sc-hlui
// @version      0.3.0
// @description  __scHLUI の Tab 機能のみをブラウザ内で実装し、右下バッジから開くビューア window に描画する
// @match        https://shinycolors.enza.fun/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

// sc-hlui (userscript 版): __scHLUI の Tab 関連機能だけを、完全に
// ブラウザ上で実装する。scheadless (sc-hlui.js + node サーバー + WebUI)
// と違い、サーバーを介さず、右下バッジのクリックで window.open した
// ビューア window の document にタブ付きページを直接描画する。
// __scHLUI.api (shot / cmd / eval) は含まない。
// 既に __scHLUI がある場合 (enza-session が sc-hlui.js を注入済みの環境)
// は即 return してそちらを優先する。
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
//   tab.state();                              // 閉じられたら true
//   tab.close();                              // 自分で閉じる
//   __scHLUI.open();                          // ビューアを開く (バッジと同じ)
(function () {
	'use strict';
	var W = (typeof unsafeWindow === 'object') ? unsafeWindow
		: (typeof window !== 'undefined' ? window : globalThis);
	if (W.__scHLUI) return; // 既存の __scHLUI がある場合は即 return

	var VERSION = '0.3.0';

	function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

	// input の spec ("bool[true]" 等) を解釈する。記法は sc-probe.d.ts の
	// ScToolArgsSpec と同じ (scheadless WebUI の parseSpecString と同一意味論)。
	function parseSpec(spec) {
		var out = { type: 'string', def: '', control: null, min: undefined, step: undefined, max: undefined, options: null };
		var m = /^\s*(\w+)\s*(?:\[([\s\S]*)\])?\s*$/.exec(String(spec || 'string'));
		if (!m) return out;
		out.type = m[1].toLowerCase();
		var tokens = m[2] !== undefined ? m[2].split(',').map(function (s) { return s.trim(); }) : [];
		if (out.type === 'bool') {
			out.def = tokens.length ? (tokens[0] === 'true' || tokens[0] === '1') : false;
		} else if (out.type === 'number') {
			out.def = tokens.length && tokens[0] !== '' ? Number(tokens[0]) : 0;
			if (tokens[1] === 'slider') {
				out.control = 'slider';
				if (tokens[2] !== undefined && tokens[2] !== '') out.min = Number(tokens[2]);
				if (tokens[3] !== undefined && tokens[3] !== '') out.step = Number(tokens[3]);
				if (tokens[4] !== undefined && tokens[4] !== '') out.max = Number(tokens[4]);
			}
		} else {
			out.type = 'string';
			out.def = tokens.length ? tokens[0] : '';
			if (tokens[1] === 'select') {
				out.control = 'select';
				out.options = tokens.slice(2);
			}
		}
		return out;
	}
	function specDefault(spec) { return parseSpec(spec).def; }

	// コンテンツツリーから id のノードを探す (section の中も再帰)。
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
			if (Array.isArray(n.table)) {
				for (var r = 0; r < n.table.length; r++) {
					var row = n.table[r];
					if (!Array.isArray(row)) continue;
					var thit = findNode(row, id);
					if (thit) return thit;
				}
			}
		}
		return null;
	}

	/** 1 タブ (型は sc-hlui.d.ts)。内容と値はこのページ内にだけ保持する。 */
	class HLUITab {
		/** @param {string} name */
		constructor(name) {
			this.name = name;
			/** @type {Array<object>} */
			this.content = [];
			/** @type {Record<string, unknown>} */
			this.values = {};
			this.closed = false;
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
			notifyChange();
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
			notifyChange();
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
			notifyChange();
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
		 * input の値を設定する。ビューアの再描画は行わない
		 * (入力中のコントロールを壊さないため。表示は次の描画で追随)。
		 * @param {string} id
		 * @param {unknown} val
		 */
		setValue(id, val) {
			this.values[id] = val;
		}
		/** タブを閉じる (ビューアから消える)。 */
		close() {
			if (this.closed) return;
			this.closed = true;
			if (tabs.get(this.name) === this) tabs.delete(this.name);
			notifyChange();
		}
		/**
		 * タブが閉じているかを返す。
		 * @returns {boolean}
		 */
		state() {
			return this.closed;
		}
		// _deliver 互換 (値変更 / 閉じる通知の取り込み)
		_receiveValue(id, value) { this.values[id] = value; }
		_receiveClose() { this.close(); }
	}

	/** @type {Map<string, HLUITab>} */
	var tabs = new Map();
	// 左タブバーのビルトイン (scheadless の tools 機能)。閉じられない。
	var TOOLS_NAME = 'Tools';
	var activeName = TOOLS_NAME; // ビューアで表示中のタブ名
	// ツール引数の上書き値と実行状態 (ビューア内でのみ保持)
	var toolValues = {};  // toolName -> { key: value }
	var toolStatus = {};  // toolName -> { state: 'running'|'done'|'error', msg: string }

	/**
	 * name のタブを開く。同じ name のタブが既にあれば新しく開かず、
	 * その HLUITab を返す。
	 * @param {string} name 一意なタブ名
	 * @returns {HLUITab | null}
	 */
	function Tab(name) {
		if (typeof name !== 'string' || !name) return null;
		if (name === TOOLS_NAME) return null; // ビルトイン表示と同名は予約
		var existing = tabs.get(name);
		if (existing && !existing.closed) return existing;
		var tab = new HLUITab(name);
		tabs.set(name, tab);
		notifyChange();
		return tab;
	}

	// ------------------------------------------------------------ ビューア
	// window.open した先の document に、左タブバー + コンテンツを描く。
	// 描画はこのスクリプト (opener) 側から DOM を組み立てて行い、
	// ビューア内の入力は tab.setValue にそのまま戻す。
	var viewer = null;

	function viewerOpen() {
		return !!(viewer && !viewer.closed);
	}

	/**
	 * ビューア window を開く (開いていればフォーカスして再描画)。
	 * window.open はユーザー操作 (バッジのクリック) からでないと
	 * ポップアップブロックされることがある。
	 * @returns {boolean} 開けたら true
	 */
	function openViewer() {
		if (viewerOpen()) {
			renderViewer();
			try { viewer.focus(); } catch (e) { /* noop */ }
			return true;
		}
		var win = null;
		try { win = W.open('', 'sc-hlui-viewer', 'width=560,height=680'); } catch (e) { /* noop */ }
		if (!win) return false;
		viewer = win;
		renderViewer();
		return true;
	}

	function notifyChange() {
		if (viewerOpen()) renderViewer();
	}

	var VIEWER_CSS = [
		'body{margin:0;font:13px/1.5 sans-serif;color:#1a1a1a;background:#f4f4f6}',
		'.layout{display:flex;min-height:100vh}',
		'.tabbar{width:150px;flex:none;background:#23232a;padding:8px 6px;box-sizing:border-box}',
		'.tabrow{display:flex;gap:4px;margin-bottom:4px}',
		'.tabbtn{flex:1;text-align:left;background:transparent;color:#ddd;border:1px solid #44444f;border-radius:6px;padding:5px 8px;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
		'.tabbtn.active{background:#4a6cf7;border-color:#4a6cf7;color:#fff}',
		'.tabx{flex:none;background:transparent;color:#999;border:1px solid #44444f;border-radius:6px;padding:5px 7px;cursor:pointer}',
		'.main{flex:1;padding:12px 14px;box-sizing:border-box;overflow:auto}',
		'.empty{color:#777}',
		'fieldset{border:1px solid #ccc;border-radius:8px;margin:0 0 10px;padding:8px 10px}',
		'table{border-collapse:collapse;margin:0 0 10px}',
		'td{border:1px solid #ccc;padding:3px 8px}',
		'.hlui-icon{height:1em;vertical-align:-0.15em;margin-right:4px}',
		'.arg-row{display:flex;align-items:center;gap:8px;margin:4px 0}',
		'.arg-name{min-width:90px;color:#333}',
		'.toggle{border:1px solid #888;border-radius:999px;padding:2px 12px;cursor:pointer;background:#ddd}',
		'.toggle.on{background:#2e9e5b;color:#fff;border-color:#2e9e5b}',
		'input[type=text],input[type=number],select{padding:3px 6px}',
		'.arg-val{color:#555;min-width:2em}',
		'.meta{color:#888;font-size:11px}',
		'legend{font-weight:bold;padding:0 4px}',
		'.runbtn{background:#4a6cf7;color:#fff;border:none;border-radius:6px;padding:5px 14px;cursor:pointer}',
		'.runbtn:disabled{background:#999;cursor:default}',
		'.toolstatus{margin-left:8px;color:#555}',
	].join('\n');

	function renderViewer() {
		if (!viewerOpen()) return;
		var doc = viewer.document;
		if (!doc || !doc.body) return;
		doc.title = 'sc-hlui';
		if (doc.head && !doc.getElementById('sc-hlui-style')) {
			var style = doc.createElement('style');
			style.id = 'sc-hlui-style';
			style.textContent = VIEWER_CSS;
			doc.head.appendChild(style);
		}
		var body = doc.body;
		while (body.firstChild) body.removeChild(body.firstChild);

		var layout = doc.createElement('div');
		layout.className = 'layout';
		body.appendChild(layout);

		// 左タブバー (先頭は閉じられないビルトインの Tools)
		var nav = doc.createElement('nav');
		nav.className = 'tabbar';
		layout.appendChild(nav);
		var names = Array.from(tabs.keys());
		if (activeName !== TOOLS_NAME && !tabs.has(activeName)) activeName = names.length ? names[0] : TOOLS_NAME;
		[TOOLS_NAME].concat(names).forEach(function (name) {
			var isTools = name === TOOLS_NAME;
			var row = doc.createElement('div');
			row.className = 'tabrow';
			var btn = doc.createElement('button');
			btn.type = 'button';
			btn.className = 'tabbtn' + (name === activeName ? ' active' : '');
			btn.textContent = name;
			btn.addEventListener('click', function () { activeName = name; renderViewer(); });
			row.appendChild(btn);
			if (!isTools) {
				var x = doc.createElement('button');
				x.type = 'button';
				x.className = 'tabx';
				x.textContent = '×';
				x.addEventListener('click', function () { var t = tabs.get(name); if (t) t.close(); });
				row.appendChild(x);
			}
			nav.appendChild(row);
		});

		// コンテンツ
		var main = doc.createElement('div');
		main.className = 'main';
		layout.appendChild(main);
		if (activeName === TOOLS_NAME) { renderTools(doc, main); return; }
		var tab = activeName ? tabs.get(activeName) : null;
		if (!tab) {
			var empty = doc.createElement('p');
			empty.className = 'empty';
			empty.textContent = 'タブがありません';
			main.appendChild(empty);
			return;
		}
		renderNodes(doc, main, tab, tab.content);
	}

	function renderNodes(doc, parent, tab, nodes) {
		(nodes || []).forEach(function (n) {
			var el = renderNode(doc, tab, n);
			if (el) parent.appendChild(el);
		});
	}

	// scheadless WebUI の renderHluiNodes と同じ意味論で 1 ノードを描く
	function renderNode(doc, tab, n) {
		if (!n || typeof n !== 'object') return null;
		if (Array.isArray(n.section)) {
			var fs = doc.createElement('fieldset');
			renderNodes(doc, fs, tab, n.section);
			return fs;
		}
		if (Array.isArray(n.table)) {
			var table = doc.createElement('table');
			var tbody = doc.createElement('tbody');
			table.appendChild(tbody);
			n.table.forEach(function (row) {
				var tr = doc.createElement('tr');
				(Array.isArray(row) ? row : []).forEach(function (cell) {
					var td = doc.createElement('td');
					if (cell && typeof cell.text === 'string') {
						td.appendChild(textSpan(doc, cell));
					}
					tr.appendChild(td);
				});
				tbody.appendChild(tr);
			});
			return table;
		}
		if (typeof n.text === 'string') {
			var tag = ['p', 'h1', 'h2', 'h3'].indexOf(n.tag) >= 0 ? n.tag : 'span';
			var el = doc.createElement(tag);
			el.className = 'hlui-text';
			el.appendChild(textSpan(doc, n));
			return el;
		}
		if (typeof n.input === 'string') return renderInput(doc, tab, n);
		if (typeof n.unsafehtml === 'string') {
			var div = doc.createElement('div');
			div.innerHTML = n.unsafehtml;
			return div;
		}
		return null;
	}

	function textSpan(doc, n) {
		var span = doc.createElement('span');
		if (typeof n.icon === 'string' && n.icon) {
			var img = doc.createElement('img');
			img.className = 'hlui-icon';
			img.src = n.icon;
			img.alt = '';
			span.appendChild(img);
		}
		span.appendChild(doc.createTextNode(n.text));
		return span;
	}

	// spec と現在値から入力コントロールを組み立てる (HLUI タブの input と
	// Tools の引数フォームで共用)。値が変わったら onValue(新しい値)。
	function renderSpecControl(doc, spec, v, disabled, onValue) {
		var cur = v;
		function emit(nv) { cur = nv; onValue(nv); }
		if (spec.type === 'bool') {
			var btn = doc.createElement('button');
			btn.type = 'button';
			var on = cur === true;
			btn.className = 'toggle' + (on ? ' on' : '');
			btn.textContent = on ? 'ON' : 'OFF';
			btn.disabled = disabled;
			btn.addEventListener('click', function () { emit(!(cur === true)); });
			return btn;
		}
		if (spec.type === 'number' && spec.control === 'slider') {
			var wrap = doc.createElement('span');
			var range = doc.createElement('input');
			range.type = 'range';
			if (spec.min !== undefined) range.min = spec.min;
			if (spec.step !== undefined) range.step = spec.step;
			if (spec.max !== undefined) range.max = spec.max;
			range.value = Number(cur);
			range.disabled = disabled;
			var val = doc.createElement('span');
			val.className = 'arg-val';
			val.textContent = String(cur);
			range.addEventListener('input', function () {
				val.textContent = String(range.value);
				emit(Number(range.value));
			});
			wrap.appendChild(range);
			wrap.appendChild(val);
			return wrap;
		}
		if (spec.type === 'number') {
			var num = doc.createElement('input');
			num.type = 'number';
			num.value = Number(cur);
			num.disabled = disabled;
			num.addEventListener('input', function () { emit(Number(num.value)); });
			return num;
		}
		if (spec.control === 'select') {
			var sel = doc.createElement('select');
			(spec.options || []).forEach(function (o) {
				var opt = doc.createElement('option');
				opt.value = o;
				opt.textContent = o;
				sel.appendChild(opt);
			});
			sel.value = String(cur);
			sel.disabled = disabled;
			sel.addEventListener('change', function () { emit(sel.value); });
			return sel;
		}
		var txt = doc.createElement('input');
		txt.type = 'text';
		txt.value = String(cur);
		txt.disabled = disabled;
		txt.addEventListener('input', function () { emit(txt.value); });
		return txt;
	}

	function renderInput(doc, tab, n) {
		var spec = parseSpec(n.spec || 'string');
		var v = tab.getValue(n.id);
		if (v === undefined) v = spec.def;
		var row = doc.createElement('div');
		row.className = 'arg-row';
		var label = doc.createElement('span');
		label.className = 'arg-name';
		label.textContent = n.input;
		row.appendChild(label);
		row.appendChild(renderSpecControl(doc, spec, v, !!n.disable, function (nv) {
			tab.setValue(n.id, nv);
			if (spec.type === 'bool') renderViewer(); // ON/OFF 表示を切り替える
		}));
		return row;
	}

	// ------------------------------------------------------------ Tools
	// scheadless の tools 機能: __scProbe.tools の一覧 + 引数指定記法の
	// フォーム + 実行 (__scProbe.run([{tool, args}]))。
	// 引数キー 'SECTION_name' の SECTION ごとに枠で表示する (WebUI と同じ)。

	// 引数キーの分解 (WebUI の parseArgSpec と同じ: 最初の '_' までが SECTION)
	function parseArgKey(key) {
		var us = key.indexOf('_');
		return us > 0 ? { section: key.slice(0, us), name: key.slice(us + 1) }
			: { section: '', name: key };
	}
	function toolArgValue(toolName, key, spec) {
		var o = toolValues[toolName];
		return (o && Object.prototype.hasOwnProperty.call(o, key)) ? o[key] : spec.def;
	}
	function resolvedToolArgs(toolName, fn) {
		var args = {};
		var specs = fn.args || {};
		Object.keys(specs).forEach(function (key) {
			args[key] = toolArgValue(toolName, key, parseSpec(specs[key]));
		});
		return args;
	}
	function renderTools(doc, main) {
		var probe = W.__scProbe;
		var tools = (probe && probe.tools) ? probe.tools : null;
		var names = tools ? Object.keys(tools).filter(function (n) { return typeof tools[n] === 'function'; }) : [];
		if (!names.length) {
			var empty = doc.createElement('p');
			empty.className = 'empty';
			empty.textContent = 'ツールがありません (__scProbe.tools 未検出)';
			main.appendChild(empty);
			return;
		}
		names.forEach(function (name) { renderTool(doc, main, name, tools[name]); });
	}
	function renderTool(doc, main, name, fn) {
		var box = doc.createElement('fieldset');
		var legend = doc.createElement('legend');
		legend.textContent = name;
		box.appendChild(legend);
		var specs = fn.args || {};
		var sections = [];
		Object.keys(specs).forEach(function (key) {
			var pk = parseArgKey(key);
			var g = null;
			sections.forEach(function (x) { if (x.section === pk.section) g = x; });
			if (!g) { g = { section: pk.section, items: [] }; sections.push(g); }
			g.items.push({ key: key, name: pk.name, spec: parseSpec(specs[key]) });
		});
		sections.forEach(function (g) {
			var parent = box;
			if (g.section) {
				parent = doc.createElement('fieldset');
				var lg = doc.createElement('legend');
				lg.textContent = g.section;
				parent.appendChild(lg);
				box.appendChild(parent);
			}
			g.items.forEach(function (it) { parent.appendChild(renderToolField(doc, name, it)); });
		});
		var row = doc.createElement('div');
		row.className = 'arg-row';
		var st = toolStatus[name];
		var run = doc.createElement('button');
		run.type = 'button';
		run.className = 'runbtn';
		run.textContent = '実行';
		run.disabled = !!(st && st.state === 'running');
		run.addEventListener('click', function () { runTool(name); });
		row.appendChild(run);
		var reset = doc.createElement('button');
		reset.type = 'button';
		reset.textContent = '規定値に戻す';
		reset.disabled = !toolValues[name] || !Object.keys(toolValues[name]).length;
		reset.addEventListener('click', function () { delete toolValues[name]; renderViewer(); });
		row.appendChild(reset);
		if (st) {
			var span = doc.createElement('span');
			span.className = 'toolstatus';
			span.textContent = st.msg;
			row.appendChild(span);
		}
		box.appendChild(row);
		main.appendChild(box);
	}
	function renderToolField(doc, toolName, it) {
		var row = doc.createElement('div');
		row.className = 'arg-row';
		var label = doc.createElement('span');
		label.className = 'arg-name';
		label.textContent = it.name;
		row.appendChild(label);
		var v = toolArgValue(toolName, it.key, it.spec);
		row.appendChild(renderSpecControl(doc, it.spec, v, false, function (nv) {
			if (!toolValues[toolName]) toolValues[toolName] = {};
			toolValues[toolName][it.key] = nv;
			if (it.spec.type === 'bool') renderViewer();
		}));
		var meta = doc.createElement('span');
		meta.className = 'meta';
		meta.textContent = '規定値 ' + (it.spec.type === 'bool' ? (it.spec.def === true ? 'ON' : 'OFF') : String(it.spec.def));
		row.appendChild(meta);
		return row;
	}
	function runTool(name) {
		var probe = W.__scProbe;
		if (!probe || typeof probe.run !== 'function' || !probe.tools || typeof probe.tools[name] !== 'function') {
			toolStatus[name] = { state: 'error', msg: 'エラー: ツールが見つかりません' };
			renderViewer();
			return;
		}
		var args = resolvedToolArgs(name, probe.tools[name]);
		toolStatus[name] = { state: 'running', msg: '実行中…' };
		renderViewer();
		probe.run([{ tool: name, args: args }]).then(function () {
			toolStatus[name] = { state: 'done', msg: '完了' };
			renderViewer();
		}).catch(function (e) {
			toolStatus[name] = { state: 'error', msg: 'エラー: ' + (e && e.message ? e.message : String(e)) };
			renderViewer();
		});
	}

	// ------------------------------------------------------------ バッジ
	function renderBadge() {
		try {
			var doc = W.document;
			if (!doc || !doc.body) return;
			if (doc.getElementById && doc.getElementById('sc-hlui-badge')) return;
			var el = doc.createElement('div');
			el.id = 'sc-hlui-badge';
			el.textContent = 'HLUI';
			el.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:99999;'
				+ 'background:#222;color:#fff;font:12px/1 sans-serif;padding:6px 10px;'
				+ 'border-radius:999px;cursor:pointer;opacity:.85;box-shadow:0 1px 4px rgba(0,0,0,.4)';
			el.addEventListener('click', function () { openViewer(); });
			doc.body.appendChild(el);
		} catch (e) { /* noop */ }
	}
	if (W.document && W.document.body) renderBadge();
	else if (W.document && W.document.addEventListener) W.document.addEventListener('DOMContentLoaded', renderBadge);

	W.__scHLUI = {
		version: VERSION,
		Tab: Tab,
		HLUITab: HLUITab,
		/** @returns {string[]} 開いているタブ名の一覧 */
		tabs: function () { return Array.from(tabs.keys()); },
		/** ビューア window を開く (バッジのクリックと同じ) */
		open: openViewer,
		/**
		 * 配送口の互換 (enza-session の hluiDeliver 等から value / close を
		 * 受けた場合にローカルのタブへ取り込む)。
		 * @param {{kind: string, name: string, id?: string, value?: unknown,
		 *   values?: Record<string, unknown>, closed?: boolean}} msg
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
			if (msg.kind === 'state') {
				if (msg.closed) { tab._receiveClose(); return true; }
				if (msg.values) Object.assign(tab.values, msg.values);
				return true;
			}
			return false;
		},
	};
})();
