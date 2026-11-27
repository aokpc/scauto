// shinycolors-auto.user.js (セミオート) のモック検証
//   1. produce-talk + vovida3 で選択肢タップとコミュ送りが走る
//   2. battle の start/stop は遷移時だけ呼ばれる
//   3. tick 実行中は次 tick が割り込まない (直列化)
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../shinycolors-auto.user.js', import.meta.url), 'utf8');

class El {
  constructor() { this.style = {}; this.children = []; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}

const active = new Set();       // 'ctx:<name>' / 'img:<file>'
let snapPath = '/produce';
const runCalls = [];
const tapCalls = [];
const timers = [];
let runImpl = () => Promise.resolve({ status: 'done' });
const battle = {
  running: false, starts: 0, stops: 0, config: {}, judgeBusy: false,
  start() { this.starts++; this.running = true; },
  stop() { this.stops++; this.running = false; },
  status() { return { running: this.running, judgeBusy: this.judgeBusy }; },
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
    run(flow) { runCalls.push(flow); return runImpl(flow); },
    tap(pt) { tapCalls.push(pt); return Promise.resolve({ changed: false }); },
    snapshotWithTree() { return { images: [], texts: [], buttons: [], scene: { path: snapPath } }; },
    snapshot() { return { images: [], texts: [], buttons: [], scene: { path: snapPath } }; },
  },
  __scBattle: battle,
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

// while ループ方式: poll スリープ (pollMs=700) を 1 つ解放すると 1 tick
// 進む。tick 内のタイマー (バトル後のタップ予約等) は全て解放して tick の
// 完了まで進める (poll スリープだけは次の tick 用に残す)。
const step = async (n = 1) => {
  for (let i = 0; i < n; i++) {
    const pi = timers.findIndex((t) => t.ms === 700);
    if (pi >= 0) { const [t] = timers.splice(pi, 1); t.cb(); }
    for (let r = 0; r < 100; r++) {
      await flush();
      const others = timers.filter((t) => t.ms !== 700);
      if (!others.length) break;
      for (let j = timers.length - 1; j >= 0; j--) {
        if (timers[j].ms !== 700) timers.splice(j, 1);
      }
      others.forEach((t) => t.cb());
    }
    await flush();
  }
};

assert.ok(sandbox.__scAuto, '__scAuto が公開されている');
assert.ok(Array.isArray(sandbox.__scProbe.contexts), 'contexts が登録されている');
sandbox.__scWing = { config: { mode: 2 } }; // 特化は sc-wing の config.mode が正
sandbox.__scAuto.start();
assert.equal(sandbox.__scAuto.status().running, true, 'ループが開始する');

// 1. コミュ送り + vovida3 選択肢
active.clear();
active.add('ctx:produce-talk');
active.add('ctx:produce-talk-vovida3');
await step();
assert.ok(runCalls.some((f) => f[0] && f[0].tapImage === 'icon_status_l_dance.png'),
  'vovida3: icon_status_l_dance.png をタップする (彼の現行指定)');
assert.ok(tapCalls.some((p) => p.x === 1100 && p.y === 30),
  'コミュ送り: 前進タップが走る');
console.log('ok: コミュ送り + vovida3');

// 1b. mode=0 のときは vovida3 をタップしない
sandbox.__scWing.config.mode = 0;
const runsBefore1b = runCalls.length;
await step();
assert.ok(!runCalls.slice(runsBefore1b).some((f) => f[0] && typeof f[0].tapImage === 'string' && f[0].tapImage.indexOf('icon_status_l_') === 0),
  'vovida3: mode=0 では属性アイコンをタップしない');
sandbox.__scWing.config.mode = 2;
console.log('ok: vovida3 mode=0 はタップしない');

// 2. battle 遷移ガード (停止は遅延: 文脈外れが battleStopMissTicks 続いたら)
active.clear();
active.add('ctx:battle');
await step();
await step();
assert.equal(battle.starts, 1, 'battle: 滞在中は start 1回だけ');
// スキル発動アニメ中の一時的な文脈外れでは stop しない (毎ターンの再取得防止)
active.clear();
for (let i = 0; i < 5; i++) { await step(); }
assert.equal(battle.stops, 0, 'battle: 一時的な文脈外れでは stop しない');
active.add('ctx:battle');
await step();
assert.equal(battle.starts, 1, 'battle: 文脈復帰で start し直さない');
assert.equal(battle.stops, 0, 'battle: 文脈復帰まで stop していない');
// 本当に離脱したら (15 tick 連続で文脈なし) stop する
active.clear();
for (let i = 0; i < 14; i++) { await step(); }
assert.equal(battle.stops, 0, 'battle: 14 tick 外れではまだ stop しない');
await step();
assert.equal(battle.stops, 1, 'battle: 15 tick 連続で外れたら stop 1回だけ');
console.log('ok: battle 遷移ガード');

// 2b. battle 自動起動時の gamemode は URL パスで分ける (/produce → 0、それ以外 → 1)
snapPath = '/produce';
active.clear(); active.add('ctx:battle');
await step();
assert.equal(battle.config.gamemode, 0, 'gamemode: /produce は 0 (オーディション)');
active.clear();
for (let i = 0; i < 15; i++) { await step(); } // stop させる
snapPath = '/fesMatchConcert';
active.add('ctx:battle');
await step();
assert.equal(battle.config.gamemode, 1, 'gamemode: /fesMatchConcert は 1 (フェス)');
active.clear();
for (let i = 0; i < 15; i++) { await step(); } // stop させる
snapPath = '/fesConcert';
active.add('ctx:battle');
await step();
assert.equal(battle.config.gamemode, 1, 'gamemode: /fesConcert は 1 (フェス)');
console.log('ok: battle gamemode は URL パスで振り分け');

// 3. 直列化: run が終わるまで次 tick は入らない
let release;
runImpl = () => new Promise((res) => { release = res; });
active.clear();
active.add('ctx:okneed');
const runsBefore = runCalls.length;
await step();   // tick が run の完了待ちに入る
await step();   // ループは tick 実行中なので、次 tick は入らない
assert.equal(runCalls.length, runsBefore + 1, '直列化: 実行中は次 tick が入らない');
release({ status: 'done' });
await flush();
await step();
assert.equal(runCalls.length, runsBefore + 2, '直列化: 完了後は次 tick が入る');
console.log('ok: tick 直列化');

// 4. produce-talk 文脈の定義: text_frame 画像が無いコミュ場面でも true になる
//    (マーカーは fast4Button)。ホーム/スケジュールでは false のまま。
{
  const talk = sandbox.__scProbe.contexts.find((c) => c.name === 'produce-talk');
  assert.ok(talk, 'contexts: produce-talk がある');
  const evalOne = (c, snap) => {
    if (Array.isArray(c.or)) return c.or.some((sub) => evalOne(sub, snap));
    if (c.path) return ((snap.scene && snap.scene.path) || '').includes(c.path);
    if (c.button) return (snap.buttons || []).some((b) => b.name === c.button);
    if (c.image) return (snap.images || []).some((i) => String(i.file || '').includes(c.image));
    return false;
  };
  const evalTalk = (snap) => talk.conditions.every((c) => evalOne(c, snap));
  const load = (name) => JSON.parse(fs.readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
  const noframe = load('produce-talk-noframe.json'); // 彼の実スナップ (2026-11-20)
  assert.ok(!(noframe.images || []).some((i) => String(i.file || '').includes('text_frame')),
    '前提: この場面には text_frame 画像が無い');
  assert.equal(evalTalk(noframe), true, 'produce-talk: text_frame 無しでも true (fast4Button 側)');
  const withFrame = load('produce-home.json');
  withFrame.images = (withFrame.images || []).concat([{ file: 'images/event/text_frame/002.png' }]);
  assert.equal(evalTalk(withFrame), true, 'produce-talk: text_frame 側でも true (or)');
  assert.equal(evalTalk(load('produce-home.json')), false, 'produce-talk: ホームでは false');
  assert.equal(evalTalk(load('produce-schedule.json')), false, 'produce-talk: スケジュールでは false');
  console.log('ok: produce-talk 文脈 (text_frame 無し対応)');
}

// 5. produce-talk-interview 文脈: 取材の依頼コミュで「取材を受けない」を選ぶ
{
  const load = (name) => JSON.parse(fs.readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
  const def = sandbox.__scProbe.contexts.find((c) => c.name === 'produce-talk-interview');
  assert.ok(def, 'contexts: produce-talk-interview がある');
  const talk = sandbox.__scProbe.contexts.find((c) => c.name === 'produce-talk');
  const evalOne = (c, snap) => {
    if (Array.isArray(c.or)) return c.or.some((sub) => evalOne(sub, snap));
    if (c.path) return ((snap.scene && snap.scene.path) || '').includes(c.path);
    if (c.button) return (snap.buttons || []).some((b) => b.name === c.button);
    if (c.image) return (snap.images || []).some((i) => String(i.file || '').includes(c.image));
    if (c.text) return (snap.texts || []).some((t) => String(t.text || '').includes(c.text));
    if (c.hasContext === 'produce-talk') return talk.conditions.every((cc) => evalOne(cc, snap));
    return false;
  };
  const snap = load('produce-talk-interview.json'); // 彼の実スナップ (2026-11-20)
  assert.ok(def.conditions.every((c) => evalOne(c, snap)),
    'interview: 実スナップで produce-talk-interview が true');
  assert.ok(!def.conditions.every((c) => evalOne(c, load('produce-talk-noframe.json'))),
    'interview: 通常コミュでは false');
  // 振る舞い: 文脈が立てば tapText で断る
  // (シナリオ3の最後の run が未解決で tick が占有されているので先に解放する)
  release({ status: 'done' });
  await flush();
  runImpl = () => Promise.resolve({ status: 'done' });
  runCalls.length = 0;
  active.clear();
  active.add('ctx:produce-talk');
  active.add('ctx:produce-talk-interview');
  await step();
  assert.ok(runCalls.some((f) => f[0] && f[0].tapText === '取材を受けない'),
    'interview: 「取材を受けない」をタップする');
  console.log('ok: produce-talk-interview (取材を受けない)');
}

// 6. onTick / offTick: 毎 tick フックの登録・上書き・削除
{
  active.clear();
  const calls = [];
  assert.equal(sandbox.__scAuto.onTick('rec', (snap, tick) => { calls.push(['v1', tick, !!snap]); }), true,
    'onTick: 登録できる');
  assert.equal(sandbox.__scAuto.onTick('bad', null), false, 'onTick: 関数でなければ登録しない');
  await step();
  await step();
  assert.equal(calls.length, 2, 'onTick: 毎 tick 呼ばれる');
  assert.ok(calls[0][2] && typeof calls[0][1] === 'number', 'onTick: (snap, tick 番号) を受け取る');
  assert.ok(calls[1][1] > calls[0][1], 'onTick: tick 番号が増える');
  // 上書き: 同じ name は新しい関数に置き換わる (1 tick に 1 回だけ呼ばれる)
  sandbox.__scAuto.onTick('rec', (snap, tick) => { calls.push(['v2', tick, !!snap]); });
  await step();
  assert.equal(calls.length, 3, 'onTick: 上書き後も 1 tick に 1 回だけ');
  assert.equal(calls[2][0], 'v2', 'onTick: 上書きされた関数が呼ばれる');
  assert.deepEqual(sandbox.__scAuto.status().tickFns, ['rec'], 'status: フック名が載る');
  // 例外を投げるフックがあっても、後ろのフックとループは止まらない
  sandbox.__scAuto.onTick('boom', () => { throw new Error('boom'); });
  let after = 0;
  sandbox.__scAuto.onTick('after', () => { after++; });
  await step();
  assert.equal(after, 1, 'onTick: 例外フックの後ろのフックも呼ばれる');
  // offTick で削除
  assert.equal(sandbox.__scAuto.offTick('rec'), true, 'offTick: 削除できる');
  assert.equal(sandbox.__scAuto.offTick('rec'), false, 'offTick: 無い name は false');
  const before = calls.length;
  await step();
  assert.equal(calls.length, before, 'offTick: 削除後は呼ばれない');
  sandbox.__scAuto.offTick('boom');
  sandbox.__scAuto.offTick('after');
  console.log('ok: onTick / offTick');
}

// 7. closeneed: sc-battle が審査員詳細 (興味値) を取得中は、そのダイアログの
//    close_button を閉じない (閉じると読みが失敗し審査員詳細が全員 '?' になる)
{
  runCalls.length = 0;
  active.clear();
  active.add('ctx:closeneed');
  battle.judgeBusy = true;
  await step();
  assert.ok(!runCalls.some((f) => f[0] && f[0].tapImage === 'close_button.png'),
    'closeneed: 審査員詳細取得中は close_button を閉じない');
  battle.judgeBusy = false;
  await step();
  assert.ok(runCalls.some((f) => f[0] && f[0].tapImage === 'close_button.png'),
    'closeneed: 取得中でなければ従来どおり閉じる');
  console.log('ok: closeneed は審査員詳細取得中は閉じない');
}

// 8. HLUI: 他と同じ state / log の 2 セクション。state は publish で
//    差し替え、log は blog が積む
{
  class FakeTab {
    constructor(name) { this.name = name; this.content = []; this.closed = false; }
    _section(id) { return this.content.find((n) => n && n.id === id && Array.isArray(n.section)); }
    writeUi(contents, id) {
      const items = JSON.parse(JSON.stringify(contents));
      if (!id || id === 'root') { this.content = items; return true; }
      const node = this._section(id);
      if (!node) return false;
      node.section = items; return true;
    }
    pushUi(contents, id) {
      const items = JSON.parse(JSON.stringify(contents));
      if (!id || id === 'root') { this.content.push(...items); return true; }
      const node = this._section(id);
      if (!node) return false;
      node.section.push(...items); return true;
    }
    state() { return this.closed; }
  }
  const tabs = {};
  sandbox.__scHLUI = { Tab: (name) => (tabs[name] = new FakeTab(name)) };
  active.clear();
  sandbox.__scAuto.stop();
  sandbox.__scAuto.start();
  const tab = tabs['sc-auto'];
  assert.ok(tab, 'HLUI: タブが作られる');
  const state = tab.content.find((n) => n.id === 'state');
  const log = tab.content.find((n) => n.id === 'log');
  assert.ok(state && Array.isArray(state.section), 'HLUI: state セクションがある');
  assert.ok(log && Array.isArray(log.section), 'HLUI: log セクションがある');
  assert.ok(state.section.some((n) => n.text === 'sc-auto'), 'HLUI: state に状態行が入る');
  const before = log.section.length;
  sandbox.__scAuto.start(); // 既に実行中です の blog
  assert.ok(log.section.length > before, 'HLUI: blog が log に積まれる');
  assert.ok(log.section[log.section.length - 1].text.includes('既に実行中'), 'HLUI: 積まれたのは blog の行');
  const logLen = log.section.length;
  await step(5); // hluiPublish で state だけが差し替わる
  assert.equal(tab.content.find((n) => n.id === 'log').section.length, logLen, 'HLUI: publish 後も log は残る');
  console.log('ok: HLUI state / log セクション (sc-auto)');
}

sandbox.__scAuto.stop();
console.log('AUTO TESTS PASSED');
