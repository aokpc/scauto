// sc-hlui.js (__scHLUI / HLUITab) のモック検証。
// fetch を偽サーバー (メモリ上のタブストア) に差し替え、setInterval を
// 手動駆動にしてポーリングを再現する。
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../sc-hlui.js', import.meta.url), 'utf8');

// ---- 偽サーバー (server.mjs の /api/hlui/* と同じ意味論)
const store = new Map();
function fakeFetch(url, opts = {}) {
  const method = opts.method || 'GET';
  const body = opts.body ? JSON.parse(opts.body) : {};
  const m = String(url).match(/\/api\/hlui\/tabs(?:\/([^/]+)(?:\/(values|close))?)?$/);
  const reply = (status, obj) => Promise.resolve({ status, json: () => Promise.resolve(obj) });
  if (!m) return reply(404, { ok: false });
  const name = m[1] ? decodeURIComponent(m[1]) : null;
  const sub = m[2];
  if (!name) return reply(200, { ok: true, tabs: [...store.values()].filter((t) => !t.closed) });
  if (!sub && method === 'GET') {
    const t = store.get(name);
    return t ? reply(200, { ok: true, tab: t }) : reply(404, { ok: false });
  }
  if (!sub && method === 'PUT') {
    let t = store.get(name);
    if (!t) { t = { name, content: [], values: {}, closed: false }; store.set(name, t); }
    if (Array.isArray(body.content)) t.content = body.content;
    if (body.values) Object.assign(t.values, body.values);
    t.closed = false;
    return reply(200, { ok: true, tab: t });
  }
  if (!sub && method === 'DELETE') { store.delete(name); return reply(200, { ok: true }); }
  if (sub === 'values' && method === 'POST') {
    let t = store.get(name);
    if (!t) { t = { name, content: [], values: {}, closed: false }; store.set(name, t); }
    t.values[body.id] = body.value;
    return reply(200, { ok: true, tab: t });
  }
  if (sub === 'close' && method === 'POST') {
    const t = store.get(name);
    if (!t) return reply(404, { ok: false });
    t.closed = true;
    return reply(200, { ok: true, tab: t });
  }
  return reply(405, { ok: false });
}

const intervals = [];
const sandbox = {
  fetch: fakeFetch,
  setInterval(cb) { intervals.push(cb); return intervals.length; },
  clearInterval() {},
  setTimeout, clearTimeout, console,
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
const pollAll = () => intervals.forEach((cb) => cb());

const H = sandbox.__scHLUI;
assert.ok(H, '__scHLUI が定義される');
assert.equal(typeof H.Tab, 'function');

// ---- Tab: 一意性と作成
const tab = H.Tab('t1');
assert.ok(tab instanceof H.HLUITab, 'HLUITab インスタンスが返る');
assert.equal(H.Tab('t1'), tab, '同じ name では同じインスタンス (開き直さない)');
assert.equal(tab.state(), false, '開いた直後は閉じていない');
await flush();
assert.ok(store.has('t1'), 'サーバー側にタブが作られる');

// ---- writeUi (root) と getValue の規定値
assert.equal(tab.writeUi([
  { text: '見出し', tag: 'h2' },
  { section: [{ text: '初期', id: 'status' }], id: 'main' },
  { input: '有効', id: 'enabled', spec: 'bool[true]' },
  { input: '回数', id: 'count', spec: 'number[0,slider,0,1,10]' },
  { unsafehtml: '<b>x</b>' },
]), true);
await flush();
assert.equal(store.get('t1').content.length, 5, 'writeUi がサーバーへ届く');
assert.equal(tab.getValue('enabled'), true, 'bool[true] の規定値');
assert.equal(tab.getValue('count'), 0, 'slider の規定値 0');
assert.equal(tab.getValue('missing'), undefined, '無い id は undefined');

// ---- setValue / setText
tab.setValue('enabled', false);
await flush();
assert.equal(store.get('t1').values.enabled, false, 'setValue がサーバーへ届く');
assert.equal(tab.setText('status', '実行中'), true);
assert.equal(tab.setText('nope', 'x'), false, '無い id の setText は false');
await flush();
assert.equal(store.get('t1').content[1].section[0].text, '実行中', 'setText がサーバーへ届く');

// ---- writeUi / pushUi (section 指定)
assert.equal(tab.writeUi([{ text: '差し替え' }], 'main'), true);
assert.equal(tab.content[1].section.length, 1, 'section の中身を置き換える');
assert.equal(tab.pushUi([{ text: '追加' }], 'main'), true);
assert.equal(tab.content[1].section.length, 2, 'pushUi は section の後ろに追加');
assert.equal(tab.pushUi([{ text: '末尾' }]), true);
assert.equal(tab.content.length, 6, 'pushUi (root) はタブ全体の後ろに追加');
assert.equal(tab.writeUi([{ text: 'x' }], 'no-such-section'), false, '無い section への writeUi は false');
await flush();
assert.equal(store.get('t1').content[1].section.length, 2, 'section 操作もサーバーへ届く');

// ---- WebUI 側の変更をポーリングで取り込む
store.get('t1').values.enabled = true; // WebUI が POST した想定
pollAll();
await flush();
assert.equal(tab.getValue('enabled'), true, 'WebUI の変更が getValue に反映される');

// ---- WebUI 側で閉じられたら state() が true
store.get('t1').closed = true;
pollAll();
await flush();
assert.equal(tab.state(), true, 'WebUI で閉じると state() が true');
const tab2 = H.Tab('t1');
assert.notEqual(tab2, tab, '閉じた後の Tab() は新しいインスタンス');
assert.equal(tab2.state(), false);
await flush();
assert.equal(store.get('t1').closed, false, '開き直すとサーバー側も開いた状態に戻る');

// ---- close(): サーバーから消えて state() が true
tab2.close();
assert.equal(tab2.state(), true, 'close() 後は state() が true');
await flush();
assert.ok(!store.has('t1'), 'close() でサーバー側のタブが消える');

// ---- 既存サーバータブの引き継ぎ (開き直さない)
store.set('pre', {
  name: 'pre', closed: false, values: { x: 1 },
  content: [{ text: '既存の内容' }],
});
const pre = H.Tab('pre');
await flush();
assert.equal(pre.content.length, 1, 'サーバー側の既存タブは内容を引き継ぐ');
assert.equal(pre.content[0].text, '既存の内容');
assert.equal(pre.getValue('x'), 1, '既存タブの values も引き継ぐ');
assert.equal(store.get('pre').content[0].text, '既存の内容', '引き継ぎで内容を上書きしない');

console.log('ok: hlui (Tab 一意性 / writeUi・pushUi・setText / getValue・setValue / ポーリング / close・引き継ぎ)');
console.log('HLUI TESTS PASSED');
