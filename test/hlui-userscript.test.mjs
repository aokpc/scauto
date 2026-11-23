// shinycolors-hlui.user.js (__scHLUI の Tab 専用・完全ブラウザ内版) の
// モック検証。サーバーは介さず、右下バッジ → window.open → ビューア
// document への直接描画までを偽 DOM で検証する。
//   - __scHLUI が無い環境では Tab 機能だけが定義され、バッジが出る
//   - 既に __scHLUI がある環境では即 return して既存を壊さない
//   - ビューアにタブとコンテンツ (text / section / table / input) が描かれ、
//     ビューア内の入力が tab の値に戻る
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../shinycolors-hlui.user.js', import.meta.url), 'utf8');

class El {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.style = {};
    this._text = '';
    this.innerHTML = '';
    this._handlers = {};
  }
  get firstChild() { return this.children[0] || null; }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; }
  addEventListener(name, fn) { (this._handlers[name] = this._handlers[name] || []).push(fn); }
  fire(name) { (this._handlers[name] || []).forEach((f) => f({ target: this })); }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent || '').join(''); }
}

function makeDocument() {
  return {
    title: '',
    head: new El('head'),
    body: new El('body'),
    createElement: (tag) => new El(tag),
    createTextNode: (t) => { const e = new El('#text'); e._text = String(t); return e; },
    getElementById: () => null,
    addEventListener: () => {},
  };
}

function makeWorld(preload) {
  const mainDoc = makeDocument();
  const opened = [];
  const runs = [];
  const toolCalls = [];
  const sandbox = { console, Promise, JSON, Object, Array, Map, setTimeout, clearTimeout };
  sandbox.document = mainDoc;
  const demoTool = Object.assign(async (ctx) => { toolCalls.push(ctx); return { done: 1 }; }, {
    args: {
      start: 'bool[true]',
      count: 'number[5,slider,0,1,10]',
      produce_mode: 'string[vocal,select,vocal,dance,visual]',
      produce_enable: 'bool[false]',
    },
  });
  sandbox.__scProbe = {
    tools: { demoTool },
    run: async (flow) => {
      runs.push(flow);
      for (const step of flow) if (step.tool) await demoTool({ args: step.args });
      return { status: 'done' };
    },
  };
  sandbox.open = () => {
    const win = { closed: false, document: makeDocument(), focus() {} };
    opened.push(win);
    return win;
  };
  sandbox.window = sandbox;
  if (preload) preload(sandbox);
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  return { sandbox, mainDoc, opened, runs, toolCalls };
}

function findAll(root, pred, out = []) {
  if (!root || typeof root !== 'object') return out;
  if (pred(root)) out.push(root);
  (root.children || []).forEach((c) => findAll(c, pred, out));
  return out;
}
const byClass = (root, cls) => findAll(root, (e) => typeof e.className === 'string' && e.className.split(' ').includes(cls));
const byText = (root, text) => findAll(root, (e) => e.children.length === 0 && e.textContent === text);

// ---- 1. 既存の __scHLUI がある場合は即 return
{
  const sentinel = { version: 'existing', Tab: () => null };
  const w = makeWorld((s) => { s.__scHLUI = sentinel; });
  assert.equal(w.sandbox.__scHLUI, sentinel, '既存の __scHLUI がそのまま残る');
  assert.equal(w.mainDoc.body.children.length, 0, 'バッジも出さない');
  console.log('ok: 既存 __scHLUI がある場合は即 return');
}

// ---- 2. データ層: Tab / writeUi / getValue / setValue
const w = makeWorld();
const H = w.sandbox.__scHLUI;
assert.ok(H, '__scHLUI が定義される');
assert.equal(typeof H.Tab, 'function', 'Tab がある');
assert.equal(H.api, undefined, 'api (shot/cmd/eval) は含まない');
const badge = w.mainDoc.body.children.find((e) => e.id === 'sc-hlui-badge');
assert.ok(badge, '右下バッジが描かれる');

const tab = H.Tab('alpha');
assert.equal(H.Tab('alpha'), tab, '同じ name は同じインスタンス');
tab.writeUi([
  { text: '見出し', tag: 'h2' },
  { section: [{ text: '状態', id: 'status' }], id: 'main' },
  { input: '有効', id: 'enabled', spec: 'bool[true]' },
  { input: '名前', id: 'label', spec: 'string[abc]' },
  { input: '回数', id: 'count', spec: 'number[5,slider,0,1,10]' },
  { table: [[{ text: 'a1' }, { text: 'a2' }]] },
]);
assert.equal(tab.getValue('enabled'), true, 'bool の規定値');
assert.equal(tab.getValue('label'), 'abc', 'string の規定値');
assert.equal(tab.getValue('count'), 5, 'number の規定値');
tab.setText('status', '実行中');
console.log('ok: Tab データ層 (writeUi / getValue / setText)');

// ---- 3. バッジ click → window.open → ビューア描画
badge.fire('click');
assert.equal(w.opened.length, 1, 'window.open が呼ばれる');
const vdoc = w.opened[0].document;
assert.ok(byText(vdoc.body, 'alpha').length >= 1, 'タブバーにタブ名');
const toolsRow = byClass(vdoc.body, 'tabrow').find((r) => r.textContent.includes('Tools'));
assert.ok(toolsRow, 'タブバー先頭に Tools がある');
assert.equal(byClass(toolsRow, 'tabx').length, 0, 'Tools は close 不可 (× が無い)');
byClass(vdoc.body, 'tabbtn').find((b) => b.textContent === 'alpha').fire('click');
assert.ok(byText(vdoc.body, '見出し').length >= 1, 'text ノードが描かれる');
assert.ok(byText(vdoc.body, '実行中').length >= 1, 'setText が反映される');
assert.ok(byText(vdoc.body, 'a1').length >= 1, 'table セルが描かれる');
const toggle = byClass(vdoc.body, 'toggle')[0];
assert.ok(toggle, 'bool はトグルボタンで描かれる');
assert.equal(toggle.textContent, 'ON', 'bool=true は ON 表示');
const range = findAll(vdoc.body, (e) => e.tagName === 'input' && e.type === 'range')[0];
assert.ok(range, 'number+slider は range で描かれる');
assert.equal(range.max, 10, 'slider の max が spec 通り');
console.log('ok: ビューア描画 (タブバー + text / section / table / input)');

// ---- 4. ビューア内の入力が tab の値に戻る
toggle.fire('click');
assert.equal(tab.getValue('enabled'), false, 'トグル click で値が反転する');
const toggle2 = byClass(vdoc.body, 'toggle')[0];
assert.equal(toggle2.textContent, 'OFF', '再描画で OFF 表示になる');
const textInput = findAll(vdoc.body, (e) => e.tagName === 'input' && e.type === 'text')[0];
textInput.value = 'xyz';
textInput.fire('input');
assert.equal(tab.getValue('label'), 'xyz', 'text 入力が値に戻る');
range.value = '8';
range.fire('input');
assert.equal(tab.getValue('count'), 8, 'slider 入力が数値で戻る');
console.log('ok: ビューア入力 → tab の値');

// ---- 5. タブの追加と × で閉じる
const tab2 = H.Tab('beta');
assert.deepEqual(H.tabs(), ['alpha', 'beta'], 'tabs() に両方並ぶ');
assert.ok(byText(vdoc.body, 'beta').length >= 1, '開いているビューアに即反映される');
const rows = byClass(vdoc.body, 'tabrow');
const betaRow = rows.find((r) => r.textContent.includes('beta'));
byClass(betaRow, 'tabx')[0].fire('click');
assert.equal(tab2.state(), true, '× で閉じられる');
assert.deepEqual(H.tabs(), ['alpha'], 'tabs() から消える');
console.log('ok: タブの追加と × で閉じる');

// ---- 6. Tools: 引数指定記法のフォームと実行
{
  const w2 = makeWorld();
  const badge2 = w2.mainDoc.body.children.find((e) => e.id === 'sc-hlui-badge');
  badge2.fire('click');
  const vd = w2.opened[0].document;
  assert.ok(byText(vd.body, 'demoTool').length >= 1, 'ツール名が表示される');
  assert.ok(byText(vd.body, 'produce').length >= 1, 'SECTION 枠 (produce) が表示される');
  const sel = findAll(vd.body, (e) => e.tagName === 'select')[0];
  assert.ok(sel, 'string+select は select で描かれる');
  assert.deepEqual(sel.children.map((o) => o.value), ['vocal', 'dance', 'visual'], 'select の選択肢');
  sel.value = 'visual';
  sel.fire('change');
  const toggles = byClass(vd.body, 'toggle');
  const enableToggle = toggles[toggles.length - 1]; // produce_enable (OFF)
  assert.equal(enableToggle.textContent, 'OFF', 'produce_enable の規定値は OFF');
  enableToggle.fire('click');
  byClass(vd.body, 'runbtn')[0].fire('click');
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(JSON.parse(JSON.stringify(w2.runs)), [[{ tool: 'demoTool', args: { start: true, count: 5, produce_mode: 'visual', produce_enable: true } }]],
    '実行: __scProbe.run([{tool, args}]) に解決済み引数が渡る');
  assert.equal(w2.toolCalls.length, 1, 'ツール関数が呼ばれる');
  assert.ok(byText(vd.body, '完了').length >= 1, '実行状態が「完了」になる');
  console.log('ok: Tools (引数フォーム + 実行)');
}

console.log('HLUI-USERSCRIPT TESTS PASSED');
