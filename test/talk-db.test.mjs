// shinycolors-auto.user.js の talkDb (秘密のメモ帳なし・__scDB 照合で
// 選択肢を自動選択) のモック検証
//   A. vovida3: 特化 (mode=2 dance) の伸びる選択肢をタップする
//   A2. mode=1 に変えると vocal の選択肢に変わる
//   B. perfect3: パーフェクトの選択肢をタップする
//   C. tension3: 全角数字の表記差を吸収して '+' をタップする
//   D. DB 未ヒットでは選択肢をタップしない
//   E. __scDB が無くても落ちない
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../shinycolors-auto.user.js', import.meta.url), 'utf8');

class El {
  constructor() { this.style = {}; this.children = []; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}

const active = new Set();
const tapCalls = [];
let currentSnap = { images: [], texts: [], buttons: [] };
const timers = [];

const DB = {
  events: [
    { type: 'vovida3', choices: [
      { text: '樹里は笑顔も可愛いと思うぞ', effect: { vo: 20, da: 0, vi: 0, mental: 5, sp: 10 } },
      { text: '格好いい決めポーズを撮ろう', effect: { vo: 0, da: 20, vi: 0, mental: 0, sp: 0 } },
      { text: 'だったら笑わないのはどうだ？', effect: { vo: 0, da: 0, vi: 20, mental: 0, sp: 0 } },
    ] },
    { type: 'perfect3', choices: [
      { text: '今の髪型も似合ってるぞ？', effect: 'グッド' },
      { text: '短い方が、樹里らしいかもな', effect: 'パーフェクト' },
      { text: '髪を伸ばしても良いかもな', effect: 'ノーマル' },
    ] },
    { type: 'tension3', choices: [
      { text: '素顔の樹里でいい', effect: '+' },
      { text: '樹里、１回深呼吸だ', effect: '0' },
      { text: '自分の個性を出せば良い', effect: '-' },
    ] },
  ],
};

const sandbox = {
  __scProbe: {
    contexts: null,
    getConsole: () => ({ log: () => {} }),
    evalConditions(conds) {
      return conds.every((c) => {
        if (c.hasContext) return active.has('ctx:' + c.hasContext);
        if (c.image) return active.has('img:' + c.image);
        return false;
      });
    },
    run() { return Promise.resolve({ status: 'done' }); },
    tap(pt) { tapCalls.push(pt); return Promise.resolve({ changed: false }); },
    snapshotWithTree() { return currentSnap; },
    snapshot() { return currentSnap; },
  },
  __scDB: DB,
  document: {
    body: new El(),
    createElement: () => new El(),
    addEventListener() {},
  },
  setInterval() { return 1; },
  clearInterval() {},
  setTimeout(cb, ms) { timers.push({ cb, ms }); return timers.length; },
  clearTimeout() {},
  Date, console,
};
sandbox.window = sandbox;
sandbox.unsafeWindow = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

const flush = async () => {
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
};

// while ループ方式: poll スリープ (pollMs=700) を 1 つ解放すると 1 tick 進む
const step = async () => {
  const pi = timers.findIndex((t) => t.ms === 700);
  if (pi >= 0) { const [t] = timers.splice(pi, 1); t.cb(); }
  await flush();
};

// 画面の選択肢 (select_frame ボタン)。texts はゲーム表記 (\r\n 入り)
function talkSnap(texts) {
  const centers = [{ x: 564, y: 114 }, { x: 212, y: 216 }, { x: 912, y: 216 }];
  return {
    images: [], texts: [],
    buttons: texts.map((t, i) => ({
      name: null,
      texture: 'images/event/select_frame/00' + (i + 1) + '.png@0,0,318x172',
      labels: [t],
      center: centers[i],
    })),
  };
}
const choiceTaps = () => tapCalls.filter((p) => !(p.x === 1100 && p.y === 30));

sandbox.__scAuto.start();
sandbox.__scWing = { config: { mode: 2 } }; // 特化は sc-wing の config.mode が正 (A は mode=2 前提)
active.add('ctx:produce-talk');
active.add('ctx:produce-talk-select3');

// A. vovida3 (画面順は Vi / Vo / Da、DB の並びと違う)
tapCalls.length = 0;
currentSnap = talkSnap(['だったら\r\n笑わないのはどうだ？', '樹里は\r\n笑顔も可愛いと思うぞ', '格好いい\r\n決めポーズを撮ろう']);
await step();
assert.deepEqual(choiceTaps(), [{ x: 912, y: 216 }], 'A: mode=2 → Da の選択肢');
console.log('ok: A vovida3 mode=2');

// A2. mode=1 (vocal)
sandbox.__scWing.config.mode = 1;
tapCalls.length = 0;
await step();
assert.deepEqual(choiceTaps(), [{ x: 212, y: 216 }], 'A2: mode=1 → Vo の選択肢');
sandbox.__scWing.config.mode = 2;
console.log('ok: A2 vovida3 mode=1');

// A3. mode=0 では vovida3 を選ばない (タップしない)
sandbox.__scWing.config.mode = 0;
tapCalls.length = 0;
await step();
assert.deepEqual(choiceTaps(), [], 'A3: mode=0 → タップしない');
console.log('ok: A3 vovida3 mode=0 はタップしない');

// A4. __scWing が無ければ vovida3 を選ばない (タップしない)
sandbox.__scWing = undefined;
tapCalls.length = 0;
await step();
assert.deepEqual(choiceTaps(), [], 'A4: wing なし → タップしない');
sandbox.__scWing = { config: { mode: 2 } };
console.log('ok: A4 vovida3 wing なしはタップしない');

// B. perfect3
tapCalls.length = 0;
currentSnap = talkSnap(['今の髪型も\r\n似合ってるぞ？', '短い方が、\r\n樹里らしいかもな', '髪を伸ばしても\r\n良いかもな']);
await step();
assert.deepEqual(choiceTaps(), [{ x: 212, y: 216 }], 'B: パーフェクトの選択肢');
console.log('ok: B perfect3');

// C. tension3 (画面は半角 1、DB は全角 １)
tapCalls.length = 0;
currentSnap = talkSnap(['素顔の樹里でいい', '樹里、\r\n1回深呼吸だ', '自分の個性を\r\n出せば良い']);
await step();
assert.deepEqual(choiceTaps(), [{ x: 564, y: 114 }], "C: '+' の選択肢");
console.log('ok: C tension3');

// D. DB 未ヒット
tapCalls.length = 0;
currentSnap = talkSnap(['知らない選択肢1', '知らない選択肢2', '知らない選択肢3']);
await step();
assert.deepEqual(choiceTaps(), [], 'D: 未ヒットではタップしない');
console.log('ok: D 未ヒット');

// E. __scDB なし
delete sandbox.__scDB;
tapCalls.length = 0;
currentSnap = talkSnap(['だったら\r\n笑わないのはどうだ？', '樹里は\r\n笑顔も可愛いと思うぞ', '格好いい\r\n決めポーズを撮ろう']);
await step();
assert.deepEqual(choiceTaps(), [], 'E: __scDB なしでも落ちずタップしない');
console.log('ok: E __scDB なし');

sandbox.__scAuto.stop();
console.log('TALK-DB TESTS PASSED');
