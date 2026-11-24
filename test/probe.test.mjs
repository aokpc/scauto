// プローブの検証ハーネス: Node の vm 上に最小ブラウザ環境 + モック Pixi
// ゲーム (stage / Text / Sprite / renderer) を作り、ユーザースクリプトを
// 読み込んで report() の Q1〜Q5 を assert する。実ゲームには接続しない。
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert';

const src = readFileSync(new URL('../shinycolors-pixi-probe.user.js', import.meta.url), 'utf8');

// ---- 最小ブラウザ環境 -------------------------------------------------
class FakeElement {
  constructor(tag) { this.tagName = tag; this.children = []; this.style = {}; }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener() {}
  remove() {}
  click() {}
}

class HTMLCanvasElement {
  constructor() {
    this.width = 750; this.height = 1334; this.style = {}; this.dispatched = [];
  }
  getContext(type) {
    if (type === '2d') {
      return { canvas: this, setTransform() {}, clearRect() {}, strokeRect() {},
        fillRect() {}, fillText() {}, measureText: (t) => ({ width: t.length * 7 }) };
    }
    return { __type: type, canvas: this };
  }
  getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, width: 375, height: 667 }; }
  addEventListener(n, f) { (this._listeners ||= {})[n] = f; }
  dispatchEvent(ev) { this.dispatched.push(ev); return true; }
}
class FakeEvent {
  constructor(type, init = {}) { this.type = type; Object.assign(this, init); }
}
class FakeTouch {
  constructor(init) { Object.assign(this, init); }
}
class CanvasRenderingContext2D {
  constructor() { this.font = '16px sans-serif'; }
  fillText() {}
  strokeText() {}
}
class Node {}

const gameCanvas = new HTMLCanvasElement();
const fakeMediaEls = [{
  tagName: 'AUDIO', currentTime: 12.5, duration: 180, paused: false,
  playbackRate: 1, loop: true, currentSrc: 'https://example.invalid/bgm.mp3', src: '',
}];
// iframe レルムの console のマーカー (getConsole テスト用)
const iframeConsoleMarker = {
  log: (...a) => console.log(...a),
  info: (...a) => console.log(...a),
  warn: (...a) => console.log(...a),
  error: (...a) => console.log(...a),
};
const listeners = {};
// ネイティブ rAF のモック: テストが __pumpNative(ms) でフレームを進める
const nativeRafQueue = new Map();
let nativeRafId = 0;
let nativeTime = 0;
const documentStub = {
  readyState: 'complete',
  body: new FakeElement('body'),
  createElement: (tag) => {
    if (tag === 'canvas') return new HTMLCanvasElement();
    const el = new FakeElement(tag);
    if (tag === 'iframe') {
      // iframe レルムの console (getConsole の復元先として検証する)
      el.contentWindow = { console: iframeConsoleMarker };
    }
    return el;
  },
  getElementById: () => null,
  querySelectorAll: (sel) => (sel === 'canvas' ? [gameCanvas]
    : sel === 'audio,video' ? fakeMediaEls : []),
  contains: () => true,
  addEventListener() {},
};

class FakeAudioContext {
  get currentTime() { return nativeTime / 1000; }
}

const sandbox = {
  console,
  document: documentStub,
  AudioContext: FakeAudioContext,
  location: { href: 'https://shinycolors.enza.fun/', pathname: '/produce' },
  history: { pushState() {}, replaceState() {} },
  navigator: { userAgent: 'probe-test' },
  performance: { getEntriesByType: () => [], now: () => nativeTime },
  requestAnimationFrame: (cb) => {
    const id = ++nativeRafId; nativeRafQueue.set(id, cb); return id;
  },
  cancelAnimationFrame: (id) => { nativeRafQueue.delete(id); },
  __pumpNative: (advanceMs) => {
    nativeTime += advanceMs || 16.7;
    const cbs = Array.from(nativeRafQueue.values());
    nativeRafQueue.clear();
    cbs.forEach((cb) => cb(nativeTime));
    return nativeTime;
  },
  HTMLCanvasElement,
  CanvasRenderingContext2D,
  Node,
  PointerEvent: FakeEvent,
  MouseEvent: FakeEvent,
  TouchEvent: FakeEvent,
  Touch: FakeTouch,
  addEventListener: (name, fn) => { listeners[name] = fn; },
  setInterval: () => 0,
  clearInterval: () => {},
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  open() {
    const popupDoc = {
      title: '',
      body: new FakeElement('body'),
      createElement: (tag) => documentStub.createElement(tag),
    };
    return {
      document: popupDoc,
      closed: false,
      focus() {},
      close() { this.closed = true; },
    };
  },
};
sandbox.window = sandbox;
vm.createContext(sandbox);

// ---- モック Pixi ゲーム ----------------------------------------------
class Container {
  constructor() {
    this.children = []; this.x = 0; this.y = 0;
    this.visible = true; this.renderable = true; this.alpha = 1; this.parent = null;
    this._events = [];
  }
  addChild(c) { c.parent = this; this.children.push(c); return c; }
  getGlobalPosition() { return { x: this.x, y: this.y }; }
  getBounds() { return { x: this.x, y: this.y, width: 200, height: 50 }; }
  eventNames() { return this._events; }
}
class TextObj extends Container {
  constructor(text, x, y) { super(); this.text = text; this.x = x; this.y = y; }
}
class SpriteObj extends Container {
  constructor(texId, x, y) {
    super(); this.x = x; this.y = y;
    this.texture = {
      textureCacheIds: [texId],
      frame: { x: 0, y: 0, width: 100, height: 40 },
      baseTexture: {
        textureCacheIds: ['atlas_common.json'],
        resource: { source: { src: 'https://example.invalid/img/' + texId } },
      },
    };
  }
}

const stage = new Container();
stage.addChild(new TextObj('プロデュース', 100, 200));
const btn = new SpriteObj('button_ok.png', 300, 900);
btn.interactive = true; btn._events = ['pointertap', 'tap']; btn.name = 'okButton';
stage.addChild(btn);
const sub = new Container();
sub.addChild(new TextObj('アイドルを選択', 50, 300));
sub.addChild(new SpriteObj('a1b2c3d4e5f6a7b8c9d0.png', 10, 10)); // ハッシュ風ID
stage.addChild(sub);

// v0.2 の実測再現: stage はグローバルから到達できない (クロージャ内)。
// PIXI 本体もプローブより後に window へ代入される。stage へは
// WebGLRenderer.render() の引数経由でのみ到達できる構成にする。
class MockWebGLRenderer {
  constructor() { this.view = gameCanvas; }
  render(root) { this.lastRendered = root; }
}
const mockPixi = {
  VERSION: '4.7.0', Application: function () {}, Container, Text: TextObj,
  Sprite: SpriteObj, WebGLRenderer: MockWebGLRenderer,
  ticker: { shared: { speed: 1 } },
};
sandbox.game = {};

// 実ページの再現: cross-origin iframe の Window は名前付きプロパティを
// 読むだけで SecurityError になる (v0.1.0 で踏んだ不具合の回帰テスト)。
// toStringTag だけ 'Window' を返し、それ以外の読み取りは全部投げる。
const crossWindow = new Proxy({}, {
  get(_t, p) {
    if (p === Symbol.toStringTag) return 'Window';
    throw new Error(`Failed to read a named property '${String(p)}' from 'Window': Blocked a frame`);
  },
  has: () => false,
  ownKeys: () => [],
});
sandbox[0] = crossWindow; // window の数値プロパティ = frame
sandbox.someFrame = crossWindow;

// プロパティを読むだけで投げる hostile なオブジェクトも混ぜる
sandbox.game.hostile = new Proxy({}, {
  get(_t, p) { throw new Error('hostile getter: ' + String(p)); },
  has: () => false,
  ownKeys: () => [],
});

// ---- プローブ読み込み → ゲーム初期化を模擬 ---------------------------
vm.runInContext(src, sandbox, { filename: 'probe.user.js' });
assert.ok(sandbox.__scProbe, '__scProbe が公開される');
// v0.14.4: ページ内パネルは廃止し、右下バッジ (クリックで openUI) に置き換えた
const badgeEl = documentStub.body.children.find((c) => c.id === 'sc-probe-badge');
assert.ok(badgeEl, 'バッジ: sc-probe-badge が body に付く');
assert.ok(!documentStub.body.children.some((c) => c.id === 'sc-probe-panel'), 'バッジ: 旧パネルは付かない');
assert.equal(sandbox.__scProbe.version, '0.15.0', 'version 0.15.0');

// PIXI 本体が後から window に代入される (defineProperty トラップが発火する)
sandbox.__mockPixi = mockPixi;
vm.runInContext('window.PIXI = __mockPixi;', sandbox);
assert.equal(sandbox.PIXI.VERSION, '4.7.0', 'PIXI トラップ後も素通しで読める');

// ゲームが renderer を作って毎フレーム stage を描画する
const renderer = new MockWebGLRenderer();
renderer.render(stage);
renderer.render(stage);
renderer.render(stage);
assert.equal(renderer.lastRendered, stage, 'render は素通しされる');

const gl = gameCanvas.getContext('webgl', { preserveDrawingBuffer: false, antialias: true });
assert.equal(gl.__type, 'webgl', 'getContext は素通しされる');

const ctx2d = new CanvasRenderingContext2D();
ctx2d.fillText('プロデュース', 10, 20); // Pixi Text 内部描画の模擬

sandbox.location.href = 'https://shinycolors.enza.fun/produce';
sandbox.history.pushState({}, '', '/produce');

// ---- report の検証 ----------------------------------------------------
const report = sandbox.__scProbe.report();

assert.equal(report.q1_pixiGlobal.present, true, 'Q1: PIXI 露出あり');
assert.equal(report.q1_pixiGlobal.version, '4.7.0', 'Q1: VERSION');

assert.equal(report.q2_stageAccess.found, true, 'Q2: stage 到達可');
assert.equal(report.q2_stageAccess.viaRenderHook, true, 'Q2: 到達経路は render フック');
assert.ok(report.q2_stageAccess.capture.renderCalls >= 3, 'Q2: render 呼び出しを記録');
assert.equal(report.q2_stageAccess.stagesDumped[0].kind, 'render-hook', 'Q2: ダンプ元は render-hook');

assert.equal(report.q3_textReadability.assessment, 'stage-text-readable', 'Q3: stage テキスト可読');
assert.ok(report.q3_textReadability.viaStageTextNodes >= 2, 'Q3: テキストノード2件以上');
assert.ok(report.q3_textReadability.viaFillTextHookDistinct >= 1, 'Q3: fillText フック記録');

assert.ok(report.q4_textures.length >= 1, 'Q4: テクスチャ集計あり');
const cls = report.q4_textures[0].classification;
assert.ok(cls.semantic >= 1, 'Q4: 意味のあるIDを semantic に分類');
assert.ok(cls.hashed >= 1, 'Q4: ハッシュ風IDを hashed に分類');

assert.ok(report.q5_urlRouting.distinctHrefs >= 2, 'Q5: URL 変化を記録');

const webgl = report.canvases.flatMap((c) => c.contexts).find((c) => c.type === 'webgl');
assert.ok(webgl, 'canvas: webgl コンテキスト記録');
assert.equal(webgl.attributes.preserveDrawingBuffer, false, 'canvas: 属性を改変していない');

const texts = report.stages[0].stats.textNodes.map((t) => t.text);
assert.ok(texts.includes('プロデュース') && texts.includes('アイドルを選択'), 'stage: テキスト内容');
const inter = report.stages[0].stats.interactives;
assert.ok(inter.some((i) => i.events.includes('pointertap')), 'stage: 対話ノード検出');

// ---- Phase 2: スナップショット / オーバーレイ / tap 実験 --------------
const snap = sandbox.__scProbe.snapshot();
assert.ok(snap, 'snapshot が取れる');
const okBtn = snap.buttons.find((b) => b.name === 'okButton');
assert.ok(okBtn, 'snapshot: okButton がボタンとして抽出される');
assert.deepEqual(okBtn.center, { x: 400, y: 925 }, 'snapshot: 中心座標');

assert.equal(sandbox.__scProbe.overlay(true), true, 'overlay ON');
assert.equal(sandbox.__scProbe.overlay(false), false, 'overlay OFF');

const repP = await sandbox.__scProbe.tap('okButton', { seq: 'pointer', wait: 10 });
assert.deepEqual(gameCanvas.dispatched.map((e) => e.type), ['pointerdown', 'pointerup'],
  'tap(pointer): イベント列');
assert.equal(gameCanvas.dispatched[0].clientX, 200, 'tap: 論理→CSS変換 X (400 * 375/750)');
assert.equal(gameCanvas.dispatched[0].clientY, 462.5, 'tap: 論理→CSS変換 Y (925 * 667/1334)');
assert.equal(repP.changed, false, 'tap: 反応なしの場合は changed=false');

gameCanvas.dispatched.length = 0;
await sandbox.__scProbe.tap('okButton', { seq: 'touch', wait: 10 });
assert.deepEqual(gameCanvas.dispatched.map((e) => e.type), ['touchstart', 'touchend'],
  'tap(touch): イベント列');

await assert.rejects(() => sandbox.__scProbe.tap('noSuchButton'), /見つからない/,
  'tap: 存在しないボタン名は候補つきでエラー');

// ---- Phase 3: シーケンサ ----------------------------------------------
gameCanvas.dispatched.length = 0;
const runRep = await sandbox.__scProbe.run([
  { waitButton: 'okButton' },
  { tap: 'okButton' },
  { waitText: 'プロデュース' },
  { tapText: 'プロデュース' },
  { sleep: 5 },
  { log: 'done' },
], { pollMs: 20, settleMs: 5 });
assert.equal(runRep.status, 'done', 'seq: 正常完了');
assert.ok(gameCanvas.dispatched.some((e) => e.type === 'pointerdown'), 'seq: tap が pointer を送る');

const dispatchedBefore = gameCanvas.dispatched.length;
const dryRep = await sandbox.__scProbe.run([{ tap: 'okButton' }], { dryRun: true, pollMs: 20, settleMs: 5 });
assert.equal(dryRep.status, 'done', 'seq: dry-run 完了');
assert.equal(gameCanvas.dispatched.length, dispatchedBefore, 'seq: dry-run はイベントを送らない');

const timeoutRep = await sandbox.__scProbe.run(
  [{ waitButton: 'ghostButton', timeout: 200 }], { pollMs: 20 });
assert.equal(timeoutRep.status, 'timeout', 'seq: 待機タイムアウト');

const condRep = await sandbox.__scProbe.run([
  { if: { text: 'プロデュース' }, then: [{ tap: 'okButton' }], else: [{ log: 'else' }] },
  { if: { button: 'ghostButton' }, then: [{ log: 'then' }], else: [{ sleep: 1 }] },
  { repeat: 2, do: [{ sleep: 1 }] },
], { pollMs: 20, settleMs: 5 });
assert.equal(condRep.status, 'done', 'seq: if / repeat');

const stopPromise = sandbox.__scProbe.run([{ sleep: 5000 }], {});
await new Promise((r) => setTimeout(r, 60));
assert.equal(sandbox.__scProbe.stop(), true, 'seq: 実行中は stop が効く');
const stopRep = await stopPromise;
assert.equal(stopRep.status, 'stopped', 'seq: 停止で終了');
assert.equal(sandbox.__scProbe.stop(), false, 'seq: 停止中以外は stop=false');

// ---- v0.4.1: 複数ルート選択 / candidates / diagnostics -----------------
const smallRoot = new Container();
smallRoot.addChild(new TextObj('小さい', 0, 0));
renderer.render(smallRoot); // lastRoot は小さい方になる
const snapRoots = sandbox.__scProbe.snapshot();
assert.ok(snapRoots.buttons.some((b) => b.name === 'okButton'),
  '複数ルート: 最後に描かれた小さいルートではなく大きい方 (stage) を選ぶ');
assert.ok(snapRoots.diagnostics.roots.length >= 2, 'diagnostics: ルート一覧');
assert.ok(snapRoots.diagnostics.roots.some((r) => r.picked && r.nodes >= 6),
  'diagnostics: picked は最大ルート');
assert.ok(snapRoots.diagnostics.eventVocab.some((v) => v.name === 'tap'),
  'diagnostics: イベント語彙に tap');

const candSprite = new SpriteObj('cand.png', 50, 50);
candSprite._events = ['touchend']; // 'tap' を持たない部品
stage.addChild(candSprite);
renderer.render(stage);
const snapCand = sandbox.__scProbe.snapshot();
assert.ok(snapCand.candidates.some((c) => c.texture && c.texture.startsWith('cand.png')),
  'candidates: touchend のみの無名ノードが拾える');
assert.ok(!snapCand.buttons.some((b) => b.texture && b.texture.startsWith('cand.png')),
  'candidates: weak は buttons に混ざらない');

// ---- v0.5.0: ポップアップ UI -------------------------------------------
const popup = sandbox.__scProbe.openUI();
assert.ok(popup && popup.document, 'popup: openUI が window を返す');
assert.equal(sandbox.__scProbe.openUI(), popup, 'popup: 開いている間は同じ window を返す');
sandbox.__scProbe.refreshUI(); // 例外なく描画・一覧構築できること
assert.equal(sandbox.__scProbe.overlay(), false, 'popup: overlay() は開閉トグル (開→閉)');
assert.equal(popup.closed, true, 'popup: トグルで閉じる');
sandbox.__scProbe.closeUI();
assert.equal(sandbox.__scProbe.overlay(false), false, 'popup: overlay(false) は閉状態');

assert.ok(Array.isArray(sandbox.__scProbe.flows.noticeDemo), 'seq: 登録フロー noticeDemo がある');
await assert.rejects(() => sandbox.__scProbe.run('noSuchFlow'), /配列か登録名/,
  'seq: 未登録フロー名はエラー');

// ---- v0.5.1: 無名 strong 昇格 / backgrounds / dedupe --------------------
const slotSprite = new SpriteObj('slot_icon.png', 300, 300);
slotSprite._events = ['tap'];
stage.addChild(slotSprite);
renderer.render(stage);
const snap51a = sandbox.__scProbe.snapshot();
const slotBtn = snap51a.buttons.find((b) => b.texture && b.texture.startsWith('slot_icon.png'));
assert.ok(slotBtn, 'v0.5.1: 無名 strong が buttons に昇格する');
assert.equal(slotBtn.id, 'tex:slot_icon.png', 'v0.5.1: id は tex:<フレーム名>');

const catcher = new Container();
catcher._events = ['tap'];
catcher.interactive = true;
catcher.getBounds = () => ({ x: 0, y: 0, width: 750, height: 1334 }); // 画面全体
stage.addChild(catcher);
renderer.render(stage);
const snap51b = sandbox.__scProbe.snapshot();
assert.ok(snap51b.backgrounds.length >= 1, 'v0.5.1: 全面キャッチャは backgrounds 行き');
assert.ok(!snap51b.buttons.some((b) => b.bounds && b.bounds.width === 750),
  'v0.5.1: 全面キャッチャは buttons に入らない');

const parentBtn = new SpriteObj('parent_btn.png', 100, 500);
parentBtn._events = ['tap'];
const childWeak = new SpriteObj('child_hit.png', 100, 500);
childWeak._events = ['touchend'];
parentBtn.addChild(childWeak);
stage.addChild(parentBtn);
renderer.render(stage);
const snap51c = sandbox.__scProbe.snapshot();
assert.ok(snap51c.buttons.some((b) => b.texture && b.texture.startsWith('parent_btn.png')),
  'v0.5.1: 親 strong は残る');
assert.ok(!snap51c.candidates.some((c) => c.texture && c.texture.startsWith('child_hit.png')),
  'v0.5.1: 同位置の子 weak は dedupe で落ちる');
assert.ok(snap51c.dupes >= 1, 'v0.5.1: dupes が数えられる');

// tapPath ステップ: パス指定で無名ボタンを押せる
gameCanvas.dispatched.length = 0;
const pathRep = await sandbox.__scProbe.run(
  [{ tapPath: slotBtn.path }], { pollMs: 20, settleMs: 5 });
assert.equal(pathRep.status, 'done', 'v0.5.1: tapPath フロー完了');
assert.ok(gameCanvas.dispatched.some((e) => e.type === 'pointerdown'),
  'v0.5.1: tapPath が pointer を送る');

// ---- v0.6.0: レコーディング ---------------------------------------------
const popup2 = sandbox.__scProbe.openUI();
assert.ok(popup2, 'rec: ポップアップを再び開ける');
assert.equal(sandbox.__scProbe.state.ui.rec, false,
  'v0.14.0: REC の既定は OFF');
sandbox.__scProbe.setRec(true);
const okBtnRec = sandbox.__scProbe.snapshot().buttons.find((b) => b.name === 'okButton');
const flowBefore = JSON.parse(sandbox.__scProbe.flowText());
gameCanvas.dispatched.length = 0;
// REC 開始から 1200ms 経ったことにする (初回操作の sleep 検証)
sandbox.__scProbe.state.ui.recLastAt = Date.now() - 1200;
const hitRec = await sandbox.__scProbe.uiTap(okBtnRec.center.x, okBtnRec.center.y);
assert.ok(hitRec && hitRec.path === okBtnRec.path, 'rec: 枠クリックで対象を特定');
const flowAfter = JSON.parse(sandbox.__scProbe.flowText());
assert.equal(flowAfter.length, flowBefore.length + 2,
  'v0.14.0: sleep + tap の2ステップ追加');
assert.ok(flowAfter[flowAfter.length - 2].sleep >= 1000 &&
  flowAfter[flowAfter.length - 2].sleep <= 2500,
  'v0.14.0: 初回は REC 開始からの経過時間が sleep になる');
assert.equal(flowAfter[flowAfter.length - 1].tapPath, okBtnRec.path, 'rec: tapPath が記録される');
assert.ok(gameCanvas.dispatched.some((e) => e.type === 'pointerdown'), 'rec: tap が実行される');

const missHit = await sandbox.__scProbe.uiTap(5, 5);
assert.equal(missHit, null, 'rec: 枠外はヒットなし');
const flowMiss = JSON.parse(sandbox.__scProbe.flowText());
assert.deepEqual(flowMiss[flowMiss.length - 1].tapAt, [5, 5], 'rec: 枠外は tapAt で記録');

sandbox.__scProbe.setRec(false);
const lenOff = JSON.parse(sandbox.__scProbe.flowText()).length;
gameCanvas.dispatched.length = 0;
await sandbox.__scProbe.uiTap(okBtnRec.center.x, okBtnRec.center.y);
assert.equal(JSON.parse(sandbox.__scProbe.flowText()).length, lenOff, 'rec OFF: 記録しない');
assert.equal(gameCanvas.dispatched.length, 0, 'rec OFF: 実行しない');
sandbox.__scProbe.setRec(true);
sandbox.__scProbe.closeUI();

// ---- v0.14.0: REC ON→OFF→ON の後は初回扱い / 2回目は前の操作から ---------
sandbox.__scProbe.openUI();
const okBtn14 = sandbox.__scProbe.snapshot().buttons.find((b) => b.name === 'okButton');
sandbox.__scProbe.setRec(false);
sandbox.__scProbe.setRec(true);
sandbox.__scProbe.state.ui.recLastAt = Date.now() - 2000;
await sandbox.__scProbe.uiTap(okBtn14.center.x, okBtn14.center.y);
const tail14 = JSON.parse(sandbox.__scProbe.flowText()).slice(-2);
assert.ok(tail14[0].sleep >= 1500 && tail14[0].sleep <= 3500,
  'v0.14.0: 再開後の初回は REC 開始からの sleep');
assert.equal(tail14[1].tapPath, okBtn14.path,
  'v0.14.0: sleep の直後に tap ステップ');
sandbox.__scProbe.state.ui.recLastAt = Date.now() - 300;
await sandbox.__scProbe.uiTap(5, 5);
const tail14b = JSON.parse(sandbox.__scProbe.flowText()).slice(-2);
assert.ok(tail14b[0].sleep >= 200 && tail14b[0].sleep <= 1500,
  'v0.14.0: 2回目は前の操作からの sleep');
assert.deepEqual(tail14b[1].tapAt, [5, 5], 'v0.14.0: tapAt でも同様');
sandbox.__scProbe.setRec(false);
sandbox.__scProbe.closeUI();

// ---- v0.12.0: 時間操作は別スクリプトに分離 (本体に無いことを確認) --------
for (const gone of ['freeze', 'thaw', 'step', 'setSpeed', 'setClock',
  'setTimerGate', 'setMediaRate', 'frameState']) {
  assert.equal(sandbox.__scProbe[gone], undefined,
    'v0.12.0: ' + gone + ' は本体プローブに無い (時間操作は別スクリプト)');
}
assert.equal(sandbox.__scProbe.snapshot().frame, undefined,
  'v0.12.0: snapshot に frame フィールドは無い');
assert.ok(Math.abs(vm.runInContext('Date.now()', sandbox) - Date.now()) < 5000,
  'v0.12.0: ページの Date は実時計のまま (本体は時計に触らない)');
assert.equal(vm.runInContext('window.Date === Date', sandbox), true,
  'v0.12.0: window.Date は差し替えられていない');


// ---- watchPos / downloadSnapshot ---------------------------------------

const okBtnW = sandbox.__scProbe.snapshot().buttons.find((b) => b.name === 'okButton');
const watchRep = await sandbox.__scProbe.watchPos(okBtnW.path, 1);
assert.ok(watchRep.samples.length >= 4, 'watch: サンプルが取れる');
assert.equal(watchRep.moved, false, 'watch: 静止ノードは moved=false');
const watchRep2 = await sandbox.__scProbe.watchPos('okButton', 1);
assert.equal(watchRep2.path, okBtnW.path, 'watch: 名前でも引ける');
assert.equal(typeof sandbox.__scProbe.downloadSnapshot, 'function',
  'v0.9.1: downloadSnapshot が公開される');

// ---- v0.10.1: watchTree -----------------------------------------------------
const treeRep0 = await sandbox.__scProbe.watchTree('(render-hook root)', 1);
assert.ok(treeRep0.watched >= 6, 'watchTree: 子孫を列挙できる');
assert.equal(treeRep0.moved.length, 0, 'watchTree: 静止ツリーは moved 空');
setTimeout(() => { btn.x += 50; }, 300);
const treeRep1 = await sandbox.__scProbe.watchTree('(render-hook root)', 1);
const movedBtn = treeRep1.moved.find((m) => m.path === okBtnW.path);
assert.ok(movedBtn, 'watchTree: 動いたノードが検出される');
assert.equal(movedBtn.rangeX, 50, 'watchTree: 移動量 rangeX=50');
btn.x -= 50;

// プローブ自身のタイマーは通常タイマー (実時間) で動く
const watchPlain = await sandbox.__scProbe.watchPos(okBtnW.path, 1);
assert.ok(watchPlain.samples.length >= 4,
  'watch: watchPos は実時間でサンプリングする');


// ---- v0.12.0: textsUnder / imagesUnder --------------------------------
assert.deepEqual(sandbox.__scProbe.textsUnder('(render-hook root)/2'),
  ['アイドルを選択'], 'textsUnder: 部分木のテキストが取れる');
assert.deepEqual(sandbox.__scProbe.textsUnder('(render-hook root)'),
  ['プロデュース', 'アイドルを選択'], 'textsUnder: ルート以下を DFS 順に集める');
assert.deepEqual(sandbox.__scProbe.textsUnder('(render-hook root)/9'),
  [], 'textsUnder: 解決できないパスは空配列');
assert.deepEqual(sandbox.__scProbe.imagesUnder('(render-hook root)/2'),
  ['a1b2c3d4e5f6a7b8c9d0.png'], 'imagesUnder: 部分木の画像ファイル名が取れる');
const allImgs = sandbox.__scProbe.imagesUnder('(render-hook root)');
assert.ok(allImgs.includes('button_ok.png') &&
  allImgs.includes('a1b2c3d4e5f6a7b8c9d0.png'),
  'imagesUnder: ルート以下を集める (他セクションの追加ノード含む)');
assert.ok(allImgs.indexOf('button_ok.png') < allImgs.indexOf('a1b2c3d4e5f6a7b8c9d0.png'),
  'imagesUnder: DFS 順');
const imgDet = sandbox.__scProbe.imagesUnderDetailed('(render-hook root)/2');
assert.equal(imgDet[0].path, '(render-hook root)/2/1',
  'imagesUnderDetailed: ノードパスつき');
const txtDet = sandbox.__scProbe.textsUnderDetailed('(render-hook root)/2');
assert.equal(txtDet[0].path, '(render-hook root)/2/0',
  'textsUnderDetailed: ノードパスつき');

// ---- v0.12.0: tap の "name path:<path>" 指定 (同名ボタンの区別) --------
const btn2 = new SpriteObj('button_ok.png', 600, 100);
btn2.interactive = true; btn2._events = ['tap']; btn2.name = 'okButton';
stage.addChild(btn2); // 同名 okButton の2個目, 中心 (700,125)
renderer.render(stage);
const btn2Path = sandbox.__scProbe.snapshot().buttons
  .find((b) => b.name === 'okButton' && b.center.x === 700).path;
assert.ok(btn2Path.endsWith('/' + (stage.children.length - 1)),
  'tap name+path: 2個目のパスが引ける');

gameCanvas.dispatched.length = 0;
await sandbox.__scProbe.tap('okButton path:' + btn2Path, { wait: 10 });
assert.equal(gameCanvas.dispatched[0].clientX, 350,
  'tap name+path: path で指定した個体 (中心700) がタップされる');
assert.equal(gameCanvas.dispatched[0].clientY, 62.5,
  'tap name+path: Y も個体の中心 (125)');

gameCanvas.dispatched.length = 0;
await sandbox.__scProbe.tap('okButton', { wait: 10 });
assert.equal(gameCanvas.dispatched[0].clientX, 200,
  'tap 名前のみ: 従来通り先頭の個体');

await assert.rejects(
  () => sandbox.__scProbe.tap('okButton path:(render-hook root)/9'),
  /見つからない/, 'tap name+path: 存在しないパスはエラー');

// シーケンサの tap / waitButton でも同じ指定が効く
gameCanvas.dispatched.length = 0;
const dupRep = await sandbox.__scProbe.run([
  { tap: 'okButton path:' + btn2Path },
]);
assert.equal(dupRep.status, 'done', 'seq tap name+path: 完了');
assert.equal(gameCanvas.dispatched[0].clientX, 350,
  'seq tap name+path: 個体がタップされる');

// ---- v0.12.0: 条件分岐 textUnder / imageUnder --------------------------
const condRep1 = await sandbox.__scProbe.run([
  { if: { textUnder: ['(render-hook root)/2', 'アイドル'] },
    then: [{ log: 'branch-yes' }], else: [{ log: 'branch-no' }] },
]);
assert.ok(condRep1.log.some((l) => l.msg.includes('branch-yes')),
  'if textUnder: 部分木にテキストがあれば then');
const condRep2 = await sandbox.__scProbe.run([
  { if: { imageUnder: ['(render-hook root)', 'a1b2c3'] },
    then: [{ log: 'img-yes' }], else: [{ log: 'img-no' }] },
]);
assert.ok(condRep2.log.some((l) => l.msg.includes('img-yes')),
  'if imageUnder: ファイル名の部分一致でも then');
const waitRep = await sandbox.__scProbe.run([
  { waitTextUnder: ['(render-hook root)/2', '選択'] },
  { waitImageUnder: ['(render-hook root)/2', 'a1b2c3d4e5f6a7b8c9d0.png'] },
]);
assert.equal(waitRep.status, 'done', 'waitTextUnder/waitImageUnder: 満たせば進む');
const waitNg = await sandbox.__scProbe.run([
  { waitTextUnder: ['(render-hook root)/2', '存在しない文言'], timeout: 300 },
]);
assert.equal(waitNg.status, 'timeout', 'waitTextUnder: 無ければタイムアウト');

// ---- v0.13.0: getContext / waitContext / if(context) -------------------
assert.equal(sandbox.__scProbe.getContext(), null,
  'context: 定義が無ければ null');
sandbox.__scProbe.contexts = [
  { name: 'any', conditions: [], priority: -1 },
  { name: 'homeLike', conditions: [{ text: 'プロデュース' }], priority: 5 },
  { name: 'idolSelect', conditions: [
    { textUnder: ['(render-hook root)/2', 'アイドル'] },
    { text: 'アイドルを選択' },
  ], priority: 10 },
  { name: 'neverMatch', conditions: [{ text: '存在しない' }], priority: 99 },
];
assert.equal(sandbox.__scProbe.contexts.length, 4,
  'context: __scProbe.contexts への代入で定義できる');
assert.equal(sandbox.__scProbe.getContext(), 'idolSelect',
  'context: 全条件を満たす中で priority 最大が勝つ (99 は条件未達で除外)');
assert.deepEqual(sandbox.__scProbe.matchContexts().map((c) => c.name),
  ['idolSelect', 'homeLike', 'any'],
  'context: matchContexts は priority 降順 (空条件は常時マッチ)');
sandbox.__scProbe.contexts.push(
  { name: 'pushed', conditions: [{ path: '/produce' }], priority: 7 });
assert.ok(sandbox.__scProbe.matchContexts().some((c) => c.name === 'pushed'),
  'context: push した定義も効く (path 条件)');

const ctxRep = await sandbox.__scProbe.run([
  { waitContext: 'idolSelect' },
  { if: { context: 'homeLike' },
    then: [{ log: 'ctx-wrong' }], else: [{ log: 'ctx-else' }] },
  { if: { context: 'idolSelect' }, then: [{ log: 'ctx-yes' }] },
]);
assert.equal(ctxRep.status, 'done', 'waitContext/if(context): 完了');
assert.ok(ctxRep.log.some((l) => l.msg.includes('ctx-yes')),
  'if(context): 現在の context と一致すれば then');
assert.ok(ctxRep.log.some((l) => l.msg.includes('ctx-else')),
  'if(context): 一致しなければ else (homeLike はマッチ集合にいても現在 context ではない)');
assert.ok(!ctxRep.log.some((l) => l.msg.includes('ctx-wrong')),
  'if(context): then 側には入らない');
const ctxNg = await sandbox.__scProbe.run([
  { waitContext: 'neverMatch', timeout: 300 },
]);
assert.equal(ctxNg.status, 'timeout', 'waitContext: ならなければタイムアウト');
sandbox.__scProbe.setContexts([]);
assert.equal(sandbox.__scProbe.getContext(), null,
  'context: setContexts([]) でクリアできる');

// ---- v0.13.1: conditions 内の context 参照 (二相評価) -------------------
sandbox.__scProbe.contexts = [
  { name: 'home', conditions: [{ text: 'プロデュース' }], priority: 5 },
  { name: 'home_login_req', conditions: [
    { context: 'home' }, { button: 'okButton' },
  ], priority: 8 },
  { name: 'selfish', conditions: [{ context: 'selfish' }], priority: 99 },
  { name: 'chain', conditions: [{ context: 'home_login_req' }], priority: 50 },
];
assert.equal(sandbox.__scProbe.getContext(), 'home_login_req',
  'context参照: 素の画面 home を参照する定義がマッチし、priority で勝つ');
const refNames = sandbox.__scProbe.matchContexts().map((c) => c.name);
assert.deepEqual(refNames, ['home_login_req', 'home'],
  'context参照: マッチ集合は参照側と素の画面だけ');
assert.ok(!refNames.includes('selfish'),
  'context参照: 自己参照は常に false (priority 99 でもマッチしない)');
assert.ok(!refNames.includes('chain'),
  'context参照: 参照先が context 参照を含むチェーンは解決されない');
const refRep = await sandbox.__scProbe.run([
  { waitContext: 'home_login_req' },
  { if: { context: 'home_login_req' }, then: [{ log: 'ref-yes' }] },
]);
assert.equal(refRep.status, 'done', 'waitContext: 参照で決まる画面でも待てる');
assert.ok(refRep.log.some((l) => l.msg.includes('ref-yes')),
  'if(context): 参照で決まった画面名とも一致する');
sandbox.__scProbe.setContexts([]);

// ---- v0.13.2: hasContext 条件 -------------------------------------------
sandbox.__scProbe.contexts = [
  { name: 'home', conditions: [{ text: 'プロデュース' }], priority: 5 },
  { name: 'sub', conditions: [{ text: 'アイドルを選択' }], priority: 1 },
  { name: 'combo', conditions: [
    { hasContext: 'sub' }, { button: 'okButton' },
  ], priority: 3 },
  { name: 'cycA', conditions: [{ hasContext: 'cycB' }], priority: 99 },
  { name: 'cycB', conditions: [{ hasContext: 'cycA' }], priority: 98 },
  { name: 'selfHas', conditions: [
    { hasContext: 'selfHas' }, { text: 'プロデュース' },
  ], priority: 97 },
];
assert.equal(sandbox.__scProbe.getContext(), 'home',
  'hasContext: 勝者は従来通り priority 最大の home');
assert.deepEqual(sandbox.__scProbe.matchContexts().map((c) => c.name),
  ['home', 'combo', 'sub'],
  'hasContext: 定義内 hasContext で combo もマッチ。循環 (cycA/cycB) と自己参照 (selfHas) はマッチしない');
const hasRep = await sandbox.__scProbe.run([
  { if: { hasContext: 'sub' },
    then: [{ log: 'has-yes' }], else: [{ log: 'has-no' }] },
  { if: { context: 'sub' },
    then: [{ log: 'ctx-yes' }], else: [{ log: 'ctx-no' }] },
  { if: { hasContext: 'combo' }, then: [{ log: 'combo-yes' }] },
  { if: { hasContext: 'noSuchContext' },
    then: [{ log: 'none-yes' }], else: [{ log: 'none-no' }] },
  { if: { hasContext: 'cycA' },
    then: [{ log: 'cyc-yes' }], else: [{ log: 'cyc-no' }] },
]);
assert.equal(hasRep.status, 'done', 'hasContext: フローが完了する (循環でハングしない)');
assert.ok(hasRep.log.some((l) => l.msg.includes('has-yes')),
  'hasContext: 勝者でない context でも conditions が true なら then');
assert.ok(hasRep.log.some((l) => l.msg.includes('ctx-no')),
  'context: 勝者でない context は else (hasContext との違い)');
assert.ok(hasRep.log.some((l) => l.msg.includes('combo-yes')),
  'hasContext: hasContext を含む定義の conditions も判定できる');
assert.ok(hasRep.log.some((l) => l.msg.includes('none-no')),
  'hasContext: 未定義の名前は false');
assert.ok(hasRep.log.some((l) => l.msg.includes('cyc-no')),
  'hasContext: 循環参照は false');
sandbox.__scProbe.setContexts([]);

// ---- v0.13.3: snap.images ------------------------------------------------
const snapImg = sandbox.__scProbe.snapshot();
assert.equal(snapImg.counts.images, snapImg.images.length,
  'snap.images: counts と一致');
const imgBtn = snapImg.images.find((i) => i.path === '(render-hook root)/1');
assert.ok(imgBtn, 'snap.images: ボタンのスプライトも含まれる');
assert.equal(imgBtn.file, 'button_ok.png', 'snap.images: ファイル名');
assert.deepEqual(imgBtn.bounds, { x: 300, y: 900, width: 200, height: 50 },
  'snap.images: 座標と大きさ (bounds)');
assert.deepEqual(imgBtn.center, { x: 400, y: 925 }, 'snap.images: 中心');
const imgSub = snapImg.images.find((i) => i.path === '(render-hook root)/2/1');
assert.equal(imgSub.file, 'a1b2c3d4e5f6a7b8c9d0.png',
  'snap.images: 非インタラクティブな画像も含まれる');

// ---- v0.13.4: ポップアップ UI (固定レイアウト / 画像リスト) --------------
sandbox.__scProbe.openUI();
const elsU = sandbox.__scProbe.state.ui.els;
assert.ok(elsU.fixedBox && elsU.scrollBox, 'UI: 固定部とスクロール部がある');
assert.ok(elsU.fixedBox.children.includes(elsU.mirror),
  'UI: ミラーは固定部にある');
assert.ok(elsU.scrollBox.children.includes(elsU.listBox),
  'UI: リストはスクロール部にある');
assert.ok(elsU.scrollBox.children.includes(elsU.status),
  'UI: ステータスはスクロール部にある');
assert.ok(elsU.scrollBox.children.includes(elsU.flowArea),
  'UI: フロー欄はスクロール部にある');
sandbox.__scProbe.refreshUI();
function collectText(el, acc) {
  if (!el) return acc;
  if (typeof el.textContent === 'string' && el.textContent) acc.push(el.textContent);
  (el.children || []).forEach((c) => collectText(c, acc));
  return acc;
}
const listTexts = collectText(elsU.listBox, []);
assert.ok(listTexts.some((t) => t.startsWith('■ images (')),
  'UI: 画像リストの見出しがある');
assert.ok(listTexts.some((t) => t.includes('button_ok.png')),
  'UI: 画像リストにファイル名が出る');
sandbox.__scProbe.state.ui.highlightImagePath = '(render-hook root)/1';
sandbox.__scProbe.refreshUI(); // 画像枠つきで描画しても落ちない
sandbox.__scProbe.state.ui.highlightImagePath = null;

// ---- v0.13.5: textUnder 存在形 / image 条件 / tapImage ------------------
{
  // textUnder [path] のみ = テキストの存在判定
  const rTu1 = await sandbox.__scProbe.run([
    { if: { textUnder: ['(render-hook root)/0'] },
      then: [{ log: 'tu-exists' }], else: [{ log: 'tu-none' }] },
  ]);
  assert.equal(rTu1.status, 'done');
  assert.ok(rTu1.log.some((l) => l.msg.includes('tu-exists')),
    'textUnder [path]: テキストのある部分木で then');
  const rTu2 = await sandbox.__scProbe.run([
    { if: { textUnder: ['(render-hook root)/2/1'] },
      then: [{ log: 'tu-exists' }], else: [{ log: 'tu-none' }] },
  ]);
  assert.ok(rTu2.log.some((l) => l.msg.includes('tu-none')),
    'textUnder [path]: テキストの無い部分木で else');
  // waitTextUnder の存在形も待てる
  const rWtu = await sandbox.__scProbe.run([
    { waitTextUnder: ['(render-hook root)/0'], timeout: 1500 },
  ]);
  assert.equal(rWtu.status, 'done', 'waitTextUnder [path]: 存在形で即成立');

  // {image} 条件: ファイル名 (完全一致 / 部分一致) で画像の存在を判定
  const rIm1 = await sandbox.__scProbe.run([
    { if: { image: 'button_ok.png' },
      then: [{ log: 'im-yes' }], else: [{ log: 'im-no' }] },
  ]);
  assert.ok(rIm1.log.some((l) => l.msg.includes('im-yes')),
    'image 条件: 完全一致で then');
  const rIm2 = await sandbox.__scProbe.run([
    { if: { image: 'button_ok' },
      then: [{ log: 'im-yes' }], else: [{ log: 'im-no' }] },
  ]);
  assert.ok(rIm2.log.some((l) => l.msg.includes('im-yes')),
    'image 条件: 部分一致でも then');
  const rIm3 = await sandbox.__scProbe.run([
    { if: { image: 'zzz_missing.png' },
      then: [{ log: 'im-yes' }], else: [{ log: 'im-no' }] },
  ]);
  assert.ok(rIm3.log.some((l) => l.msg.includes('im-no')),
    'image 条件: 無い画像で else');
  // context 定義の conditions でも使える
  sandbox.__scProbe.setContexts([
    { name: 'hasOkImg', conditions: [{ image: 'button_ok.png' }], priority: 1 },
  ]);
  assert.equal(sandbox.__scProbe.getContext(), 'hasOkImg',
    'image 条件: context 定義でも成立する');
  sandbox.__scProbe.setContexts([]);

  // {tapImage}: 0 番目の中心をタップする (出現待ちつき)
  const beforeTaps = gameCanvas.dispatched.length;
  const rTi = await sandbox.__scProbe.run([
    { tapImage: 'a1b2c3d4e5f6a7b8c9d0.png' },
  ]);
  assert.equal(rTi.status, 'done', 'tapImage: 存在する画像で done');
  assert.ok(gameCanvas.dispatched.length > beforeTaps,
    'tapImage: canvas へイベントが送られた');
  const rTiTo = await sandbox.__scProbe.run([
    { tapImage: 'zzz_missing.png', timeout: 300 },
  ]);
  assert.equal(rTiTo.status, 'timeout', 'tapImage: 無い画像は timeout');
}

// ---- v0.13.6: snapshotWithTree -------------------------------------------
{
  const snapT = sandbox.__scProbe.snapshotWithTree();
  assert.ok(snapT && snapT.tree, 'snapshotWithTree: tree が含まれる');
  assert.equal(snapT.tree.path, '(render-hook root)', 'tree: ルートのパス');
  assert.equal(snapT.tree.children[1].name, 'okButton', 'tree: ノード名が読める');
  assert.ok(
    snapT.tree.children[1].texture.textureCacheIds.includes('button_ok.png'),
    'tree: テクスチャ情報が読める');
  assert.equal(snapT.counts.buttons, snapImg.counts.buttons,
    'snapshotWithTree: 通常スナップショットの内容も入っている');
  assert.equal(sandbox.__scProbe.snapshot().tree, undefined,
    'snapshot: tree は含まれない');
}

// ---- v0.13.7: {tool} ステップ / __scProbe.tools --------------------------
{
  const toolCalls = [];
  sandbox.__scProbe.tools = {
    mark: (ctx) => { toolCalls.push(ctx.args); },
    withSnap: (ctx) => { toolCalls.push(ctx.snap ? 'snap-ok' : 'snap-null'); },
    asyncTool: async () => {
      await new Promise((r) => setTimeout(r, 10));
      toolCalls.push('async-done');
    },
    boom: () => { throw new Error('tool boom'); },
  };
  const rTool = await sandbox.__scProbe.run([
    { tool: 'mark', args: { n: 1 } },
    { tool: 'withSnap' },
    { tool: 'asyncTool' },
    { tool: 'mark', args: { n: 2 } },
  ]);
  assert.equal(rTool.status, 'done', 'tool: 通常実行で done');
  assert.deepEqual(toolCalls[0], { n: 1 }, 'tool: args が渡る');
  assert.equal(toolCalls[1], 'snap-ok', 'tool: snap が渡る');
  assert.equal(toolCalls[2], 'async-done', 'tool: Promise の完了を待つ');
  assert.deepEqual(toolCalls[3], { n: 2 }, 'tool: 順番に実行される');
  // tools.名前 = fn の追加登録でも呼べる
  let extraCalled = 0;
  sandbox.__scProbe.tools.extra = () => { extraCalled++; };
  const rExtra = await sandbox.__scProbe.run([{ tool: 'extra' }]);
  assert.equal(rExtra.status, 'done');
  assert.equal(extraCalled, 1, 'tool: 後から追加した関数も呼べる');
  // 未登録・例外は error
  const rNoTool = await sandbox.__scProbe.run([{ tool: 'missing_xyz' }]);
  assert.equal(rNoTool.status, 'error', 'tool: 未登録は error');
  const rBoom = await sandbox.__scProbe.run([{ tool: 'boom' }]);
  assert.equal(rBoom.status, 'error', 'tool: 例外は error になる');
  // dryRun では実行しない
  toolCalls.length = 0;
  const rDry = await sandbox.__scProbe.run(
    [{ tool: 'mark', args: { n: 9 } }], { dryRun: true });
  assert.equal(rDry.status, 'done');
  assert.equal(toolCalls.length, 0, 'tool: dryRun では実行しない');
  sandbox.__scProbe.tools = {};
}

// ---- v0.13.8: evalConditions ----------------------------------------------
{
  const ec = sandbox.__scProbe.evalConditions;
  assert.equal(ec([]), true, 'evalConditions: 空配列は true');
  assert.equal(ec([{ button: 'okButton' }]), true,
    'evalConditions: button 条件');
  assert.equal(ec([{ button: 'okButton' }, { text: 'プロデュース' }]), true,
    'evalConditions: 全条件が満たされれば true');
  assert.equal(ec([{ button: 'okButton' }, { text: 'zzz' }]), false,
    'evalConditions: 1つでも欠ければ false');
  assert.equal(ec([{ image: 'button_ok.png' }]), true,
    'evalConditions: image 条件も使える');
  assert.equal(ec([{ textUnder: ['(render-hook root)/0'] }]), true,
    'evalConditions: textUnder 存在形も使える');
  assert.equal(ec('not-an-array'), false,
    'evalConditions: 配列以外は false');
  // 例外を投げる条件は未達扱い
  const evil = {};
  Object.defineProperty(evil, 'button', {
    get() { throw new Error('evil'); },
  });
  assert.equal(ec([evil]), false, 'evalConditions: 例外条件は false');
  // context / hasContext も if と同じ意味で使える
  sandbox.__scProbe.setContexts([
    { name: 'base', conditions: [{ button: 'okButton' }], priority: 0 },
  ]);
  assert.equal(ec([{ context: 'base' }]), true,
    'evalConditions: {context} は勝者と比較');
  assert.equal(ec([{ hasContext: 'base' }]), true,
    'evalConditions: {hasContext} は定義の成立を見る');
  assert.equal(ec([{ hasContext: 'nope' }]), false,
    'evalConditions: 未定義の hasContext は false');
  sandbox.__scProbe.setContexts([]);
  // snap を渡せばそのスナップショットで評価する
  const snapArg = sandbox.__scProbe.snapshot();
  assert.equal(ec([{ button: 'okButton' }], snapArg), true,
    'evalConditions: snap 引数でも評価できる');
}

// ---- v0.14.3: {or: [...]} 条件 ---------------------------------------------
{
  const ec = sandbox.__scProbe.evalConditions;
  assert.equal(ec([{ or: [{ button: 'ghostButton' }, { button: 'okButton' }] }]), true,
    'or: どれか1つ満たされれば true');
  assert.equal(ec([{ or: [{ button: 'ghostButton' }, { text: 'zzz' }] }]), false,
    'or: 全て欠ければ false');
  assert.equal(ec([{ or: [{ image: 'button_ok.png' }] }, { text: 'プロデュース' }]), true,
    'or: 通常条件と AND で組み合わせられる');
  assert.equal(ec([{ or: [] }]), false, 'or: 空グループは false');
  assert.equal(ec([{ or: [{ or: [{ button: 'okButton' }] }] }]), true,
    'or: 入れ子も評価できる');
  // hasContext は or の対象外: グループ内では満たさないものとして読み飛ばす
  sandbox.__scProbe.setContexts([
    { name: 'base', conditions: [{ button: 'okButton' }], priority: 0 },
  ]);
  assert.equal(ec([{ or: [{ hasContext: 'base' }, { button: 'ghostButton' }] }]), false,
    'or: hasContext は対象外 (成立していても数えない)');
  assert.equal(ec([{ or: [{ hasContext: 'base' }, { button: 'okButton' }] }]), true,
    'or: hasContext 以外の条件で true になる');
  assert.equal(ec([{ hasContext: 'base' }]), true,
    'or: トップレベルの hasContext は従来どおり使える');
  // context 定義の conditions でも or が使える
  sandbox.__scProbe.setContexts([
    { name: 'either', conditions: [{ or: [{ image: 'button_ok.png' }, { button: 'ghostButton' }] }], priority: 0 },
  ]);
  assert.equal(sandbox.__scProbe.getContext(), 'either',
    'or: context 定義の conditions でも使える');
  sandbox.__scProbe.setContexts([]);
}

// ---- v0.13.9: getConsole (console の取り戻し) ------------------------------
{
  const gc = sandbox.__scProbe.getConsole;
  assert.equal(typeof gc, 'function', 'getConsole: 公開されている');
  assert.equal(typeof gc().log, 'function',
    'getConsole: 通常時も log できる console が返る');
  // ゲーム側に console を書き換えられた状況を再現する:
  // 現在の console も、起動時に捕捉された console も両方汚染する
  const realConsoleObj = sandbox.console;
  const realLogFn = realConsoleObj.log;
  realConsoleObj.log = function () { /* 飲み込む偽物 */ };
  sandbox.console = {
    log: function () {}, info: function () {},
    warn: function () {}, error: function () {},
  };
  try {
    const recovered = gc();
    assert.notEqual(recovered, sandbox.console,
      'getConsole: 上書きされた console は返さない');
    assert.equal(recovered, iframeConsoleMarker,
      'getConsole: iframe レルムの console を取り戻す');
    assert.equal(gc(), recovered,
      'getConsole: 取り戻した console はキャッシュされる');
  } finally {
    realConsoleObj.log = realLogFn;
    sandbox.console = realConsoleObj;
  }
}

// ---- v0.14.1: 中心が画面外のボタンは buttons に入らず excluded (off-screen) になる
{
  const offBtn = new SpriteObj('button_off.png', 300, 1500); // 中心 (400,1525): 画面 (750x1334) の下外
  offBtn.interactive = true; offBtn._events = ['pointertap', 'tap']; offBtn.name = 'offScreenButton';
  stage.addChild(offBtn);
  const edgeBtn = new SpriteObj('button_edge.png', 300, 1300); // 中心 (400,1325): 画面内 (下端にかかる)
  edgeBtn.interactive = true; edgeBtn._events = ['pointertap', 'tap']; edgeBtn.name = 'edgeButton';
  stage.addChild(edgeBtn);
  const snapOff = sandbox.__scProbe.snapshot();
  assert.equal(snapOff.buttons.some((b) => b.name === 'offScreenButton'), false,
    'off-screen: 中心が画面外のボタンは buttons に入らない');
  assert.equal(snapOff.buttons.some((b) => b.name === 'edgeButton'), true,
    'off-screen: 中心が画面内なら下端にかかっていても buttons に入る');
  const exclOff = (snapOff.diagnostics.excluded || []).find((e) => e.name === 'offScreenButton');
  assert.ok(exclOff && exclOff.reason === 'off-screen',
    'off-screen: excluded に reason off-screen で記録される');
  stage.children.splice(stage.children.indexOf(offBtn), 1);
  stage.children.splice(stage.children.indexOf(edgeBtn), 1);
}

// ---- v0.14.2: 描画が止まった大きなルートより、描画中のルートを選ぶ
{
  const recStage = sandbox.__scProbe.state.pixi.roots.find((r) => r.root === stage);
  assert.ok(recStage, 'pickRoot: stage のルート記録がある');
  const savedLastAt = recStage.lastAt;
  recStage.lastAt = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // 10分前に停止したことにする
  renderer.render(smallRoot); // 小さいルートだけが描画中
  const snapStale = sandbox.__scProbe.snapshot();
  assert.ok(snapStale.texts.some((t) => t.text === '小さい'),
    'pickRoot: 停止した大ルートではなく描画中の小ルートを選ぶ');
  assert.ok(!snapStale.buttons.some((b) => b.name === 'okButton'),
    'pickRoot: 停止した stage のボタンは拾わない');
  recStage.lastAt = savedLastAt;
  renderer.render(stage); // stage を描画し直して以後を通常に戻す
  const snapBack = sandbox.__scProbe.snapshot();
  assert.ok(snapBack.buttons.some((b) => b.name === 'okButton'),
    'pickRoot: stage が描画中なら従来どおり大きい方を選ぶ');
}

console.log('ALL TESTS PASSED');
console.log('  Q1 PIXI', report.q1_pixiGlobal.version,
  '| Q2 stages', report.q2_stageAccess.stagesDumped.map((s) => `${s.candidatePath}:${s.nodes}nodes`).join(','),
  '| Q3', report.q3_textReadability.assessment,
  '| Q4', JSON.stringify(cls),
  '| Q5 urls', report.q5_urlRouting.distinctHrefs);
