// sc-halo の tick 実行の検証: 合成スナップを台本に、週進行・招待・約束・
// 合同練習・オーディション・ライブ〜終了画面のタップ列を確認する。
// node --test test/halo-auto.test.mjs
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert';
import vm from 'node:vm';

const src = readFileSync(new URL('../shinycolors-halo.user.js', import.meta.url), 'utf8');

class El {
  constructor() { this.style = {}; this.children = []; this.textContent = ''; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}

function makeWorld() {
  const world = {
    snap: { images: [], texts: [], buttons: [] },
    taps: [],
    swipes: [],
    timers: [],
  };
  const sandbox = {
    __scProbe: {
      contexts: [],
      setContexts(c) { this.contexts = c; },
      getConsole: () => ({ log: () => {} }),
      snapshotWithTree: () => world.snap,
      snapshot: () => world.snap,
      tap: (target) => {
        world.taps.push(typeof target === 'string' ? target : { x: target.x, y: target.y });
        return Promise.resolve({ changed: true });
      },
      swipe: (from, to) => {
        world.swipes.push({ from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } });
        return Promise.resolve({ changed: true });
      },
    },
    document: {
      body: new El(),
      createElement: () => new El(),
      addEventListener() {},
      getElementById: () => null,
    },
    setTimeout: (fn, ms) => { world.timers.push({ fn, ms }); return world.timers.length; },
    clearTimeout() {},
    Date, console,
  };

  // HLUI の偽物: writeUi / pushUi の意味論だけ再現し、内容を保持する
  world.hluiTabs = {};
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
  sandbox.__scHLUI = { Tab: (name) => (world.hluiTabs[name] = new FakeTab(name)) };
  sandbox.window = sandbox;
  sandbox.unsafeWindow = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  world.halo = sandbox.__scHalo;
  // 1 tick 分進める: poll (700ms) の sleep を 1 つ解放し、内部 sleep も流す
  world.tick = async () => {
    const i = world.timers.findIndex((t) => t.ms === 700);
    assert.ok(i >= 0, 'poll sleep が積まれている');
    const [t] = world.timers.splice(i, 1);
    t.fn();
    for (let guard = 0; guard < 50; guard++) {
      await new Promise((r) => setImmediate(r));
      const rest = world.timers.filter((x) => x.ms !== 700);
      if (!rest.length) break;
      world.timers = world.timers.filter((x) => x.ms === 700);
      for (const x of rest) x.fn();
    }
    await new Promise((r) => setImmediate(r));
  };
  return world;
}

// ------------------------------------------------------------ スナップ台本

const T = (text, x, y) => ({ text, center: { x, y } });
const IMG = (file, x, y) => ({ file, center: x == null ? undefined : { x, y } });
const BTN = (name, x, y, texture) => ({ name, center: { x, y }, texture });
const adviceTexts = () => Array.from({ length: 9 }, (_, i) => T('x0', 576 + i * 25, 58));

const homeSnap = (week, opts = {}) => ({
  scene: { path: '/produce' },
  images: [IMG('produce_header_sixth_base.png'), IMG('sixth_season_02.png'), IMG('text_week_' + week + '.png')],
  texts: opts.advice ? opts.advice.map((v, i) => T('x' + v, 576 + i * 25, 58)) : adviceTexts(),
  buttons: [
    BTN('produceButton', 133, 514),
    BTN('btnRest', 369, 557),
    ...(opts.growth === false ? [] : [BTN('btnGrowth', 991, 458)]),
    ...(opts.unit ? [BTN('btnUnit', 700, 560)] : []),
  ],
});

const growthSnap = (pts, opts = {}) => {
  const labels = [
    ['Vocal＋10', 250, 189], ['Dance＋10', 700, 302], ['Visual＋10', 250, 415], ['メンタル＋10', 700, 528],
    ['Vocal上限＋10', 250, 215], ['Dance上限＋10', 700, 328], ['Visual上限＋10', 250, 441], ['メンタル上限＋10', 700, 554],
  ];
  const texts = [
    ...pts.map((p, i) => T(String(p), [631, 739, 848, 959, 1069][i], 53)),
    ...labels.map(([t, x, y]) => T(t, x, y)),
    ...labels.map(([, x, y]) => T('0回', x + 180, y)),
    T('120', 214, 578), T('120', 347, 578), T('120', 478, 578), T('115', 613, 578),
    T('500', 214, 604), T('500', 347, 604), T('500', 478, 604), T('500', 613, 604),
    ...(opts.danceCost ? [T('10', 736, 340)] : []),
    ...(opts.danceCapCost ? [T('10', 736, 370)] : []),
    ...(opts.allCost ? [T('10', 119, 235), T('10', 314, 451), T('10', 924, 564)] : []),
  ];
  const buttons = [];
  for (const [, x, y] of labels) {
    const bx = x > 550 ? 1032 : 516;
    buttons.push(BTN('plusButton', bx - 40, y - 6), BTN('maxButton', bx, y - 6));
  }
  buttons.push(BTN(null, 1046, 589, 'acquire_button.png@1,1,10x10'));
  buttons.push(BTN(null, 51, 589, 'back_button.png@1,1,10x10'));
  return { scene: { path: '/produce' }, images: [], texts, buttons };
};

const scheduleSnap = (base, opts = {}) => ({
  scene: { path: '/produce' },
  images: [
    IMG('produce_header_sixth_base.png'), IMG(opts.camp ? 'sixth_season_02_camp.png' : 'sixth_season_02.png'), IMG('text_week_8.png'),
    ...[1, 2, 3, 4, 5, 6].map((n) => IMG('action_table_action_button_' + n + '.png', 171 + n * 146, 467)),
    IMG('action_table_base_' + base + '.png', 568, 320),
    IMG('trouble_rate_base.png', 1032, 168),
    ...(opts.unlocked ? [IMG('tab_3_on_audition_live.png'), IMG('tab_3_off_audition_live.png')] : [IMG('tab_3_lock_audition_live.png')]),
    ...(opts.promise ? [IMG('promise_icon_s.png', 409, 416)] : []),
  ],
  texts: [T(String(opts.trouble || 0), 1032, 208), ...(opts.advice ? opts.advice.map((v, i) => T('x' + v, 576 + i * 25, 58)) : adviceTexts())],
  buttons: [
    BTN('decisionButton', 1046, 589),
    ...(opts.joint ? [BTN(null, 115, 457, 'on_joint_practice.png@1,1,10x10')] : []),
  ],
});

const inviteSnap = (adviceText) => ({
  scene: { path: '/produce' },
  images: [IMG('produce_invitation_team_base.png')],
  texts: [T('櫻木 真乃（さくらぎ まの）', 568, 200), T(adviceText, 568, 300)],
  buttons: [BTN('inviteToTeamButton', 861, 446), BTN('closeProduceInvitationButton', 597, 446)],
});

const jointSnap = (specShortage) => ({
  scene: { path: '/produce' },
  images: [
    IMG('joint_practice_carousel_base.png'),
    ...(specShortage ? [IMG('joint_practice_carousel_lesson_card_shortage_label.png', 683, 412)] : []),
  ],
  texts: [T('歌唱力強化\n練習', 415, 255), T('安定感強化\n練習', 686, 223), T('表現力強化\n練習', 973, 255)],
  buttons: [
    BTN('base', 412, 321, 'joint_practice_carousel_content_base_0.png@1,1,10x10'),
    BTN('base', 682, 305, 'joint_practice_carousel_content_base_0.png@1,1,10x10'),
    BTN('base', 970, 321, 'joint_practice_carousel_content_base_0.png@1,1,10x10'),
    BTN('decisionButton', 1046, 589),
  ],
});

const auditionSnap = (centerRate, opts = {}) => ({
  scene: { path: '/produce' },
  images: [IMG('audition_carousel_content_base_audition.png'), IMG('audition_carousel_content_genre_dance.png', 761, 264),
    ...(opts.camp ? [IMG('sixth_season_02_camp.png')] : [])],
  texts: [
    T('％', 463, 322), T('100', 434, 321),
    T('％', 761, 310), T(String(centerRate), 716, 309),
    T('％', 1031, 321), T('72', 1002, 320),
  ],
  buttons: [BTN('decisionButton', 1046, 589), BTN('arrowNext', 1078, 321)],
});

async function ticks(w, snap, n) {
  w.snap = snap;
  for (let i = 0; i < n; i++) await w.tick();
}

// ------------------------------------------------------------ シナリオ

test('A: 週進行 (成長→レッスン決定→招待見送り→翌週)', async () => {
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  await ticks(w, homeSnap(8), 1); // 成長画面へ
  await ticks(w, growthSnap([0, 78, 0, 0, 0]), 1); // Dance 行を max で割り振り
  await ticks(w, growthSnap([0, 78, 0, 0, 0]), 1); // 習得する
  await ticks(w, { scene: { path: '/produce' }, images: [], texts: [T('成長確認', 568, 300)], buttons: [] }, 1); // 確認ダイアログ
  await ticks(w, growthSnap([0, 0, 0, 0, 0], { danceCost: true, allCost: true }), 1); // 全行 pt 不足 → 戻る
  await ticks(w, homeSnap(8), 1); // 同じ週は成長済み → スケジュールへ
  await ticks(w, scheduleSnap(1), 1); // ダンスレッスンを選択
  await ticks(w, scheduleSnap(2), 1); // 決定
  await ticks(w, inviteSnap('「ボーカルアドバイス」「メンタルアドバイス」「ひらめきアドバイス」「お仕事アドバイス」が獲得可能'), 1); // 特化でない → 見送り
  await ticks(w, { scene: { path: '/produce' }, images: [], texts: [T('勧誘せずに終了しますか？', 568, 300)], buttons: [BTN(null, 657, 381, 'terminate_cancel_button.png@1,1,10x10')] }, 1); // 見送りを確定
  await ticks(w, homeSnap(7), 1); // 翌週: 成長画面へ
  assert.deepEqual(w.taps, [
    'btnGrowth',
    { x: 1032, y: 296 },
    { x: 1046, y: 589 },
    { x: 657, y: 564 },
    { x: 51, y: 589 },
    'produceButton',
    { x: 463, y: 467 },
    'decisionButton',
    'closeProduceInvitationButton',
    { x: 657, y: 381 },
    'btnGrowth',
  ]);
  w.halo.stop();
});

test('B: 招待で特化アドバイスが獲得可能なら勧誘する', async () => {
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  await ticks(w, inviteSnap('「ダンスアドバイス」「メンタルアドバイス」が獲得可能'), 1);
  assert.deepEqual(w.taps, ['inviteToTeamButton']);
  w.halo.stop();
});

test('C: 約束コミュは特化なら受け、他は断る', async () => {
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  const promise = (text) => ({
    scene: { path: '/produce' },
    images: [],
    texts: [T('いいよ', 212, 190), T('ごめん', 912, 190), T(text, 568, 500)],
    buttons: [BTN('fast4Button', 1046, 100), BTN('menuButton', 60, 60)],
  });
  await ticks(w, promise('今度のダンスレッスン、二週間後でもいい？'), 1);
  await ticks(w, promise('ボーカルレッスンに付き合ってほしい'), 1);
  assert.deepEqual(w.taps, [{ x: 212, y: 217 }, { x: 912, y: 217 }]);
  w.halo.stop();
});

test('C2: 約束コミュはトラブル率>0で特化でも断り、お休みは無条件で受ける', async () => {
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  const promise = (text) => ({
    scene: { path: '/produce' },
    images: [],
    texts: [T('いいよ', 212, 190), T('ごめん', 912, 190), T(text, 568, 500)],
    buttons: [BTN('fast4Button', 1046, 100), BTN('menuButton', 60, 60)],
  });
  await ticks(w, scheduleSnap(2, { trouble: 5 }), 1); // スケジュールでトラブル率 5% を観測
  w.taps.length = 0;
  await ticks(w, promise('今度のダンスレッスン、二週間後でもいい？'), 1); // 特化でもトラブル率>0 → 断る
  await ticks(w, promise('明日はお休みしたいな'), 1); // お休みは無条件で受ける
  assert.deepEqual(w.taps, [{ x: 912, y: 217 }, { x: 212, y: 217 }]);
  w.halo.stop();
});

test('D: 合同練習 (特化カードが中央で不足なしなら実行、不足なら閉じる)', async () => {
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  await ticks(w, scheduleSnap(1, { joint: true, unlocked: true }), 1); // パネルを開く
  await ticks(w, jointSnap(false), 1); // 安定感 (中央) を実行
  assert.deepEqual(w.taps, [{ x: 115, y: 457 }, 'decisionButton']);
  w.halo.stop();

  const w2 = makeWorld();
  w2.halo.start({ mode: 2 });
  await ticks(w2, scheduleSnap(1, { joint: true, unlocked: true }), 1);
  await ticks(w2, jointSnap(true), 1); // 不足 → 閉じる
  assert.deepEqual(w2.taps, [{ x: 115, y: 457 }, { x: 117, y: 159 }]);
  w2.halo.stop();
});

test('E: ライブ週 → ライブ選択 (行タップ→待ち→挑戦) → 結果 → 終了画面', async () => {
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  const liveHome = {
    scene: { path: '/produce' },
    images: [IMG('produce_header_sixth_base.png'), IMG('sixth_season_02_live.png')],
    texts: adviceTexts(),
    buttons: [BTN('produceButton', 133, 514), BTN('btnRest', 369, 557)],
  };
  const liveSelect = {
    scene: { path: '/produce' },
    images: [IMG('sixth_auto_concert_list_concert_base.png'), IMG('sixth_season_02_live.png')],
    texts: [T('「ファーストライブ～Vocal～」を解放', 520, 158), T('「ファーストライブ～Dance～」を解放', 523, 314), T('「ファーストライブ～Visual～」を解放', 521, 470)],
    buttons: [
      BTN('base', 555, 196, 'sixth_auto_concert_list_concert_base.png@1,1,10x10'),
      BTN('base', 555, 352, 'sixth_auto_concert_list_concert_base.png@1,1,10x10'),
      BTN('base', 555, 508, 'sixth_auto_concert_list_concert_base.png@1,1,10x10'),
      BTN(null, 657, 567, 'challenge_button.png@1,1,10x10'),
      BTN(null, 479, 567, 'cancel_button.png@1,1,10x10'),
    ],
  };
  await ticks(w, liveHome, 1); // ライブ選択へ
  await ticks(w, liveSelect, 1); // Dance の行をタップ
  await ticks(w, liveSelect, 1); // 1 tick 待つ (タップなし)
  await ticks(w, liveSelect, 1); // 挑戦
  await ticks(w, { scene: { path: '/produce' }, images: [IMG('auto_concert_result_success_stamp.png')], texts: [], buttons: [BTN('nextButton', 1046, 589)] }, 1); // 結果
  await ticks(w, { scene: { path: '/produce' }, images: [], texts: [], buttons: [BTN('btnDecide', 1046, 589), BTN('btnLookBack', 874, 589)] }, 1); // 評価/誕生画面
  await ticks(w, { scene: { path: '/produce' }, images: [], texts: [], buttons: [BTN('birthButton', 657, 448)] }, 1); // 誕生確認 (birthButton は意図的に無効化済み → タップしない)
  await ticks(w, { scene: { path: '/produce' }, images: [], texts: [T('プロデュースクリア報酬', 568, 100)], buttons: [] }, 1); // クリア報酬
  await ticks(w, { scene: { path: '/produce' }, images: [], texts: [], buttons: [BTN('okButton', 1044, 589)] }, 1); // カード画面
  assert.deepEqual(w.taps, [
    'produceButton',
    { x: 555, y: 352 },
    { x: 657, y: 567 },
    'nextButton',
    'btnDecide',
    { x: 568, y: 549 },
    'okButton',
  ]);
  w.halo.stop();
});

test('F: HLUI の state / log セクション (state は差し替え、log は blog が積む)', async () => {
  const w = makeWorld();
  w.halo.start();
  const tab = w.hluiTabs['sc-halo'];
  assert.ok(tab, 'F: HLUI タブが作られる');
  const state = tab.content.find((n) => n.id === 'state');
  const log = tab.content.find((n) => n.id === 'log');
  assert.ok(state && Array.isArray(state.section), 'F: state セクションがある');
  assert.ok(log && Array.isArray(log.section), 'F: log セクションがある');
  assert.ok(log.section.some((n) => typeof n.text === 'string' && n.text.includes('開始')), 'F: blog (開始) が log に積まれる');
  w.halo.stop();
});

test('H: 成長ロック判定はテキストで行う (ホームの鍵アイコンでは誤反応しない)', async () => {
  // 実機 (2026-11-24) で確認: skill_panel_lock.png は S1 ホームのスキルパネルに
  // 常時表示されるため、画像判定だとホームで誤ってダイアログ扱いし続けた。
  // 本物のダイアログ (halo-07) は文言テキスト「成長はシーズン２から解放されます」
  // でのみ区別できる。また halo-05 は目標パネルが開いた状態の実キャプチャで、
  // パネルは名前なしの閉じボタン (テクスチャのみ) で閉じる必要がある
  const fixture = (name) => JSON.parse(readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url), 'utf8'));
  const s1Home = {
    scene: { path: '/produce' },
    images: [IMG('produce_header_sixth_base.png'), IMG('sixth_season_01.png'), IMG('text_week_4.png')],
    texts: adviceTexts(),
    buttons: [BTN('produceButton', 133, 514), BTN('btnRest', 369, 557), BTN('btnGrowth', 991, 458)],
  };
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  await ticks(w, fixture('halo-05-home'), 1); // 目標パネルを閉じる (鍵アイコンでは誤反応しない)
  await ticks(w, s1Home, 1); // 成長へ
  await ticks(w, fixture('halo-07-growth'), 1); // 本物のロックダイアログ → 閉じる
  await ticks(w, s1Home, 1); // 同じ週は成長済み → スケジュールへ
  assert.deepEqual(w.taps, [{ x: 568, y: 569 }, 'btnGrowth', { x: 568, y: 381 }, 'produceButton']);
  w.halo.stop();
});

test('I: 招待の見送り確認は文言で判定し、閉じボタンを押し直さない', async () => {
  // 実機 (2026-11-24) で確認: 確認ダイアログが出ても土台の勧誘画面がツリーに
  // 残るため screen は 'invite' のまま変わらず、screen 条件では確定できなかった。
  // また見送りボタンを毎 tick 押し直すと、確定で閉じた直後に開き直してしまう
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  const inv = inviteSnap('「ボーカルアドバイス」「メンタルアドバイス」「ひらめきアドバイス」「お仕事アドバイス」が獲得可能');
  await ticks(w, inv, 1); // 見送り (閉じる)
  await ticks(w, inv, 1); // 確認ダイアログが出るまで待つ: 押し直さない
  const confirm = {
    scene: { path: '/produce' },
    images: [IMG('produce_invitation_team_base.png')],
    texts: [T('櫻木 真乃（さくらぎ まの）', 568, 200), T('勧誘せずに終了しますか？', 568, 300)],
    buttons: [BTN('inviteToTeamButton', 861, 446), BTN('closeProduceInvitationButton', 597, 446), BTN(null, 657, 381, 'terminate_cancel_button.png@1,1,10x10')],
  };
  await ticks(w, confirm, 1); // 土台が残っていても文言で判定して確定する
  assert.deepEqual(w.taps, ['closeProduceInvitationButton', { x: 657, y: 381 }]);
  w.halo.stop();
});

test('G: オーディションタブでは中央カードを押して一覧を開く', async () => {
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  await ticks(w, scheduleSnap(1, { unlocked: true }), 1); // タブを開く
  await ticks(w, auditionSnap(100), 1); // 中央カード → 一覧を開く
  assert.deepEqual(w.taps, [{ x: 107, y: 307 }, { x: 682, y: 301 }]);
  w.halo.stop();
});

test('J: ライブ挑戦確認ポップアップ (リスト無し) では produceButton を押さず挑戦し、詳細ポップアップは閉じる', async () => {
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  const confirm = {
    scene: { path: '/produce' },
    images: [IMG('produce_header_sixth_base.png'), IMG('sixth_season_02_live.png'), IMG('confirm_auto_concert_pop_base_sixth.png', 568, 294)],
    texts: adviceTexts(),
    buttons: [
      BTN('produceButton', 146, 522), BTN('btnRest', 365, 554),
      BTN(null, 479, 566, 'cancel_button.png@405,531,148x70'),
      BTN(null, 657, 566, 'challenge_button.png@583,531,148x70'),
    ],
  };
  await ticks(w, confirm, 1);
  assert.deepEqual(w.taps, [{ x: 657, y: 566 }]);
  const detail = {
    scene: { path: '/produce' },
    images: [IMG('produce_header_sixth_base.png'), IMG('sixth_season_02_live.png'), IMG('confirm_auto_concert_pop_base_sixth.png', 568, 294)],
    texts: adviceTexts(),
    buttons: [
      BTN('produceButton', 146, 522), BTN('btnRest', 365, 554),
      BTN(null, 568, 566, 'cancel_button.png@494,531,148x70'),
    ],
  };
  await ticks(w, detail, 1);
  assert.deepEqual(w.taps, [{ x: 657, y: 566 }, { x: 568, y: 566 }]);
  w.halo.stop();
});

test('K: spec2000 (招待はジャンル系で勧誘 / 成長は上限を plus で / 合同練習は総合優先 / オデは走査)', async () => {
  // K1: 招待 — 特化でないジャンル系アドバイスでも勧誘し、ジャンル系が無ければ見送る
  const w = makeWorld();
  w.halo.start({ mode: 2, spec2000: true });
  await ticks(w, inviteSnap('「ボーカルアドバイス」「メンタルアドバイス」「ひらめきアドバイス」「お仕事アドバイス」が獲得可能'), 1);
  assert.deepEqual(w.taps, ['inviteToTeamButton']); // 目標A では見送る候補を勧誘する
  w.halo.stop();
  const w1 = makeWorld();
  w1.halo.start({ mode: 2, spec2000: true });
  await ticks(w1, inviteSnap('「メンタルアドバイス」「お仕事アドバイス」が獲得可能'), 1);
  assert.deepEqual(w1.taps, ['closeProduceInvitationButton']);
  w1.halo.stop();

  // K2: 成長 — 特化が上限到達なら上限行とステータス行を交互に plus する (pt が尽きるまで、max は使わない)
  const w2 = makeWorld();
  w2.halo.start({ mode: 2, spec2000: true });
  const g = growthSnap([0, 100, 0, 0, 0], { danceCost: true, danceCapCost: true });
  g.texts = g.texts.map((t) => (t.center.x === 347 && t.center.y === 578 ? T('500', 347, 578) : t)); // Dance 値 500 = 上限 500
  await ticks(w2, g, 1);
  assert.deepEqual(w2.taps, Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? { x: 992, y: 322 } : { x: 992, y: 296 }))); // 上限 (322) → ステータス (296) の交互 ×5 (pt 100 / 1タップ 10)
  await ticks(w2, g, 1); // 習得する
  assert.equal(w2.taps[w2.taps.length - 1].x, 1046);
  w2.halo.stop();

  // K3: 合同練習 — 総合能力強化練習 (中央・不足なし) を特化より優先して実行
  const w3 = makeWorld();
  w3.halo.start({ mode: 2, spec2000: true });
  const j = jointSnap(false);
  j.texts = [T('歌唱力強化\n練習', 415, 255), T('総合能力強化\n練習', 686, 223), T('安定感強化\n練習', 973, 255)];
  await ticks(w3, j, 1);
  assert.deepEqual(w3.taps, ['decisionButton']);
  w3.halo.stop();
  // K3b: 総合が不足なら特化の強化練習へ (中央でなければ寄せる)
  const w3b = makeWorld();
  w3b.halo.start({ mode: 2, spec2000: true });
  const jb = jointSnap(false);
  jb.texts = [T('歌唱力強化\n練習', 415, 255), T('総合能力強化\n練習', 686, 223), T('安定感強化\n練習', 973, 255)];
  jb.images = [IMG('joint_practice_carousel_base.png'), IMG('joint_practice_carousel_lesson_card_shortage_label.png', 683, 412)];
  await ticks(w3b, jb, 1);
  assert.deepEqual(w3b.taps, [{ x: 970, y: 321 }]);
  w3b.halo.stop();

});

test('L: 勧誘確認ダイアログは decision テクスチャ (y<450) で確定する', async () => {
  const w = makeWorld();
  w.halo.start({ mode: 2, spec2000: true });
  await ticks(w, inviteSnap('「ボーカルアドバイス」「メンタルアドバイス」が獲得可能'), 1); // 勧誘する
  const confirm = {
    scene: { path: '/produce' },
    images: [IMG('produce_invitation_team_base.png')],
    texts: [T('勧誘確認', 412, 220), T('櫻木 真乃を\rチームメンバーに勧誘しますか？', 568, 309)],
    buttons: [
      BTN('inviteToTeamButton', 861, 446), BTN('closeProduceInvitationButton', 597, 446),
      BTN(null, 479, 393, 'cancel_button.png@1,1,10x10'), BTN(null, 657, 393, 'decision_button.png@1,1,10x10'),
    ],
  };
  await ticks(w, confirm, 1);
  assert.deepEqual(w.taps, ['inviteToTeamButton', { x: 657, y: 393 }]);
  w.halo.stop();
});

test('M: 招待は候補を1人ずつ処理する (勧誘済みは除外、選択→勧誘→確認→全員処理で終了)', async () => {
  const F = (n, x) => IMG('images/content/characters/character_profile_footer/' + n + '.png', x, 541);
  const inv = (opts = {}) => ({
    scene: { path: '/produce' },
    images: [
      IMG('produce_invitation_team_base.png'),
      F('001', 464), F('002', 598),
      ...(opts.invited1 === false ? [] : [IMG('produce_invitation_label_invited.png', 461, 572)]),
      ...(opts.invited2 ? [IMG('produce_invitation_label_invited.png', 595, 572)] : []),
      IMG('character_profile_select_frame.png', opts.frameX || 463, 539),
    ],
    texts: opts.name
      ? [T(opts.name, 617, 133), T(opts.advice, 728, 202)]
      : [T('櫻木 真乃（さくらぎ まの）', 617, 133), T('「ボーカルアドバイス」「メンタルアドバイス」が獲得可能', 728, 202)],
    buttons: [BTN('inviteToTeamButton', 861, 446), BTN('closeProduceInvitationButton', 597, 446)],
  });
  const w = makeWorld();
  w.halo.start({ mode: 2, spec2000: true });
  await ticks(w, inv(), 1); // 真乃は勧誘済み → 次候補 (002) を選択
  await ticks(w, inv({ frameX: 597, name: '八宮 めぐる（はちみや めぐる）', advice: '「ダンスアドバイス」「メンタルアドバイス」が獲得可能' }), 1); // 勧誘
  const confirm = {
    scene: { path: '/produce' },
    images: [IMG('produce_invitation_team_base.png')],
    texts: [T('勧誘確認', 412, 220), T('八宮 めぐるを\rチームメンバーに勧誘しますか？', 568, 309)],
    buttons: [BTN(null, 479, 393, 'cancel_button.png@1,1,10x10'), BTN(null, 657, 393, 'decision_button.png@1,1,10x10')],
  };
  await ticks(w, confirm, 1); // 確認ダイアログを確定
  await ticks(w, inv({ invited2: true, frameX: 597, name: '八宮 めぐる（はちみや めぐる）', advice: '「ダンスアドバイス」「メンタルアドバイス」が獲得可能' }), 1); // 全員処理済み → 終了
  assert.deepEqual(w.taps, [
    { x: 598, y: 541 },
    'inviteToTeamButton',
    { x: 657, y: 393 },
    'closeProduceInvitationButton',
  ]);
  w.halo.stop();
});

test('N: 誕生確認ダイアログ (無名の fes_idol_decide) をテクスチャで確定する', async () => {
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  const ending = JSON.parse(readFileSync(new URL('./fixtures/halo-68-ending.json', import.meta.url), 'utf8'));
  await ticks(w, ending, 1);
  assert.deepEqual(w.taps, [{ x: 657, y: 431 }]);
  w.halo.stop();
});

test('O: spec2000 の総合は効率100%の週だけ撃つ (58%は見送り)', async () => {
  const jbase = jointSnap(false);
  jbase.texts = [T('歌唱力強化\n練習', 415, 255), T('総合能力強化\n練習', 686, 223), T('安定感強化\n練習', 973, 255), T('練習効率 58%', 121, 511)];
  const w = makeWorld();
  w.halo.start({ mode: 2, spec2000: true });
  await ticks(w, jbase, 1);
  // 総合は撃たず、特化の安定感カード (右) を中央へ寄せるフォールバック
  assert.deepEqual(w.taps, [{ x: 970, y: 321 }]);
  w.halo.stop();

  const j100 = jointSnap(false);
  j100.texts = [T('歌唱力強化\n練習', 415, 255), T('総合能力強化\n練習', 686, 223), T('安定感強化\n練習', 973, 255), T('練習効率 100%', 121, 511)];
  const w2 = makeWorld();
  w2.halo.start({ mode: 2, spec2000: true });
  await ticks(w2, j100, 1);
  assert.deepEqual(w2.taps, ['decisionButton']);
  w2.halo.stop();
});

test('Q: 左端 (x<430) の候補はスワイプで域内へ寄せてからタップする', async () => {
  const F = (n, x) => IMG('images/content/characters/character_profile_footer/' + n + '.png', x, 541);
  const base = (footers) => ({
    scene: { path: '/produce' },
    images: [IMG('produce_invitation_team_base.png'), ...footers,
      IMG('character_profile_select_frame.png', 731, 539)], // 選択は 008 のまま
    texts: [T('幽谷 霧子（ゆうこく きりこ）', 617, 133), T('「ダンスアドバイス」が獲得可能', 728, 202)],
    buttons: [BTN('inviteToTeamButton', 861, 446), BTN('closeProduceInvitationButton', 597, 446)],
  });
  const w = makeWorld();
  w.halo.start({ mode: 2, spec2000: true });
  // めぐる (003) が左端 x=330 にいる: タップせずスワイプで右へ寄せる
  await ticks(w, base([F('003', 330), F('008', 732)]), 3);
  assert.deepEqual(w.taps, []);
  assert.deepEqual(w.swipes, [{ from: { x: 700, y: 541 }, to: { x: 890, y: 541 } }]); // 520-330=+190
  // スワイプで x=520 へ移動した想定: 着地待ち (5tick) を過ぎたら通常タップ
  await ticks(w, base([F('003', 520), F('008', 732)]), 8);
  assert.deepEqual(w.taps, [{ x: 520, y: 541 }]);
  w.halo.stop();
});

test('R: 合宿でも通常どおりオーディションを受ける (3総合チャート: 合宿1はオデ×2)', async () => {
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  await ticks(w, scheduleSnap(1, { unlocked: true, camp: true }), 1); // タブを開く
  await ticks(w, auditionSnap(100, { camp: true }), 1); // 中央カード → 一覧を開く
  assert.deepEqual(w.taps, [{ x: 107, y: 307 }, { x: 682, y: 301 }]);
  w.halo.stop();
});

test('T: S2 は目途 (残り週+アドバイス総数) に届くまで合同・オデに行かない', async () => {
  // T1: 残8週 + 20個 = 28 < 44 → 集め継続: 合同もタブも開かずレッスン
  const w = makeWorld();
  w.halo.start({ mode: 2, spec2000: true });
  await ticks(w, scheduleSnap(1, { unlocked: true, joint: true, advice: [20, 0, 0, 0, 0, 0, 0, 0, 0] }), 1);
  await ticks(w, scheduleSnap(2, { unlocked: true, joint: true, advice: [20, 0, 0, 0, 0, 0, 0, 0, 0] }), 1);
  assert.deepEqual(w.taps, [{ x: 463, y: 467 }, 'decisionButton']);
  w.halo.stop();

  // T2: 残8週 + 40個 = 48 ≥ 44 → 目途到達: まずホームへ戻って全員離脱する
  const w2 = makeWorld();
  w2.halo.start({ mode: 2, spec2000: true });
  await ticks(w2, scheduleSnap(1, { unlocked: true, advice: [40, 0, 0, 0, 0, 0, 0, 0, 0] }), 1);
  assert.deepEqual(w2.taps, [{ x: 51, y: 589 }]);
  w2.halo.stop();
});

test('U: 目途到達 → 全員離脱 (チーム情報→編集→離脱確定) → 以後の勧誘はキャンセル', async () => {
  const teamEditSnap = (n) => ({
    scene: { path: '/produce' },
    images: [IMG('unit_member_base.png', 300, 300)],
    texts: [T('チーム編集', 568, 100)],
    buttons: [
      ...Array.from({ length: n }, (_, i) => BTN('memberRemoveButton', 356 + i * 216, 484)),
      BTN(null, 51, 589, 'back_button.png@1,1,10x10'),
    ],
  });
  const leaveConfirmSnap = () => ({
    scene: { path: '/produce' },
    images: [],
    texts: [T('チーム離脱確認', 412, 220), T('八宮めぐるをチームから離脱させますか？', 568, 309)],
    buttons: [
      BTN(null, 479, 439, 'cancel_button.png@1,1,10x10'),
      BTN(null, 657, 439, 'temporary_unit_leave_button.png@1,1,10x10'),
    ],
  });
  const teamInfo = JSON.parse(readFileSync(new URL('./fixtures/halo-82-team-info.json', import.meta.url), 'utf8'));
  const w = makeWorld();
  w.halo.start({ mode: 2, spec2000: true });
  await ticks(w, homeSnap(4, { unit: true, advice: [40, 0, 0, 0, 0, 0, 0, 0, 0] }), 1); // 残4週+40個=44 → 目途到達、btnUnit
  await ticks(w, teamInfo, 1); // チーム編集を開く
  await ticks(w, teamEditSnap(2), 1); // 1人目の離脱ボタン
  await ticks(w, leaveConfirmSnap(), 1); // 離脱を確定
  await ticks(w, teamEditSnap(1), 1); // 2人目の離脱ボタン
  await ticks(w, leaveConfirmSnap(), 1); // 離脱を確定
  await ticks(w, teamEditSnap(0), 1); // 全員離脱完了 → 戻る
  await ticks(w, scheduleSnap(1, { unlocked: true, advice: [40, 0, 0, 0, 0, 0, 0, 0, 0] }), 1); // 解禁後はタブを開く
  await ticks(w, inviteSnap('「ダンスアドバイス」が獲得可能'), 1); // 離脱後は勧誘キャンセル
  assert.deepEqual(w.taps, [
    'btnUnit',
    { x: 1034, y: 587 },
    { x: 356, y: 484 },
    { x: 657, y: 439 },
    { x: 356, y: 484 },
    { x: 657, y: 439 },
    { x: 51, y: 589 },
    { x: 107, y: 307 },
    'closeProduceInvitationButton',
  ]);
  w.halo.stop();
});

// スナップ全体の中心 y を dy ずらす (スクロールで一覧が動いた状態の再現)
const shiftedY = (snap, dy) => {
  const c = JSON.parse(JSON.stringify(snap));
  const sh = (o) => { if (o && o.center) o.center = { x: o.center.x, y: Math.round((o.center.y + dy) * 10) / 10 }; };
  (c.images || []).forEach(sh); (c.texts || []).forEach(sh); (c.buttons || []).forEach(sh);
  return c;
};

test('V: オーディションは一覧で特化pt最大 (成功率90%以上) を中央へ寄せて選んで決定する', async () => {
  const listSnap = JSON.parse(readFileSync(new URL('./fixtures/halo-88-audition-list.json', import.meta.url), 'utf8'));
  const closedSnap = { ...listSnap, images: listSnap.images.filter((i) => i.file !== 'audition_up_list_base.png') };
  const centeredSnap = shiftedY(listSnap, -71); // 最良行 (625) の y を 391 → 320 (画面中央) へ
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  await ticks(w, closedSnap, 1); // 中央カード → 一覧を開く
  await ticks(w, listSnap, 1); // Da pt 最大は banner 625 (成功率99% / pt 88) だが中央から外れている → スワイプで寄せる
  await ticks(w, centeredSnap, 1); // 中央に来た → selectButton
  await ticks(w, closedSnap, 1); // パネルが閉じたら決定
  assert.deepEqual(w.swipes, [{ from: { x: 700, y: 320 }, to: { x: 700, y: 249 } }]); // ずれ 71px 分を上へ
  assert.deepEqual(w.taps, [{ x: 682, y: 301 }, { x: 920, y: 319.7 }, 'decisionButton']);
  w.halo.stop();
});

test('W: 一覧に成功率90%以上の候補がなければ閉じてレッスンへ戻る', async () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/halo-88-audition-list.json', import.meta.url), 'utf8'));
  const closedSnap = { ...raw, images: raw.images.filter((i) => i.file !== 'audition_up_list_base.png') };
  const listSnap = { ...raw, texts: raw.texts.map((t) => (t.center && t.center.x >= 900 && /^\d+$/.test(t.text)) ? { ...t, text: '50' } : t) };
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  await ticks(w, closedSnap, 1); // 一覧を開く
  await ticks(w, listSnap, 1); // 全行 50% → 閉じる
  await ticks(w, closedSnap, 1); // 閉じたらレッスンタブへ
  assert.deepEqual(w.taps, [{ x: 682, y: 301 }, { x: 1027, y: 43 }, { x: 117, y: 159 }]);
  w.halo.stop();
});

test('X: 一覧の最良行にボタンがなく中央から外れていればスワイプで寄せてから選ぶ', async () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/halo-88-audition-list.json', import.meta.url), 'utf8'));
  const closedSnap = { ...raw, images: raw.images.filter((i) => i.file !== 'audition_up_list_base.png') };
  const noSel = { ...raw, buttons: raw.buttons.filter((b) => !(b.name === 'selectButton' && b.center && b.center.y === 390.7)) };
  const centeredSnap = shiftedY(raw, -71); // 最良行 (625) の y を 391 → 320 (画面中央) へ
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  await ticks(w, closedSnap, 1); // 一覧を開く
  await ticks(w, noSel, 1); // 最良行 (625) のボタンがない + 中央から外れている → スワイプ
  await ticks(w, centeredSnap, 1); // 中央 + ボタンあり → select
  await ticks(w, closedSnap, 1); // パネルが閉じたら決定
  assert.equal(w.swipes.length, 1);
  assert.deepEqual(w.taps, [{ x: 682, y: 301 }, { x: 920, y: 319.7 }, 'decisionButton']);
  w.halo.stop();
});

test('Y: 成長は通常時もロックステップ (上限/ステータス交互・特化以外・メンタルも対象)', async () => {
  // Y1: 特化が上限到達なら上限行とステータス行を交互に plus する (pt が尽きるまで、max は使わない)
  const w1 = makeWorld();
  w1.halo.start({ mode: 2 });
  const g1 = growthSnap([0, 100, 0, 0, 0], { danceCost: true, danceCapCost: true });
  g1.texts = g1.texts.map((t) => (t.center.x === 347 && t.center.y === 578 ? T('500', 347, 578) : t)); // Dance 値 500 = 上限 500
  await ticks(w1, g1, 1);
  assert.deepEqual(w1.taps, Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? { x: 992, y: 322 } : { x: 992, y: 296 }))); // 上限 → ステータスの交互 ×5
  w1.halo.stop();

  // Y2: 特化が目標到達なら他の属性を強化する (Vocal のステータス行を max)
  const w2 = makeWorld();
  w2.halo.start({ mode: 2 });
  const g2 = growthSnap([78, 0, 0, 0, 0]);
  g2.texts = g2.texts.map((t) => (t.center.x === 347 && t.center.y === 578 ? T('1000', 347, 578) : t)); // Dance 値 1000 = 目標到達
  await ticks(w2, g2, 1);
  assert.deepEqual(w2.taps, [{ x: 516, y: 183 }]);
  w2.halo.stop();

  // Y3: Vo/Da/Vi が基準値到達 + pt 温存範囲ならメンタルを強化する (メンタルのステータス行を max)
  // (合成スナップではメンタル行のコスト欄に現在値表示が重なるため Vo pt も持たせる。
  //  Vo は値 700 = 基準値で pt 150 < 200 なので温存ルールでスキップされる)
  const w3 = makeWorld();
  w3.halo.start({ mode: 2 });
  const g3 = growthSnap([150, 0, 0, 78, 0]);
  g3.texts = g3.texts.map((t) => {
    if (t.center.y !== 578) return t;
    if (t.center.x === 214) return T('700', 214, 578);
    if (t.center.x === 347) return T('1000', 347, 578);
    if (t.center.x === 478) return T('700', 478, 578);
    return t;
  });
  await ticks(w3, g3, 1);
  assert.deepEqual(w3.taps, [{ x: 1032, y: 522 }]);
  w3.halo.stop();

  // Y4: 基準値以上の属性は pt 残量が 200 未満になったら強化をやめる (温存ルール、制限は撤廃)
  const w4 = makeWorld();
  w4.halo.start({ mode: 2 });
  const g4 = growthSnap([0, 250, 0, 0, 0], { danceCost: true, danceCapCost: true });
  g4.texts = g4.texts.map((t) => {
    if (t.center.x === 347 && t.center.y === 578) return T('1000', 347, 578); // Dance 値 1000 = 基準値
    if (t.center.x === 347 && t.center.y === 604) return T('1000', 347, 604); // Dance 上限 1000
    return t;
  });
  await ticks(w4, g4, 1);
  // 交互タップ: 残量 250 → 230 → 210 → 190 (<200) で停止 = 3 ペア
  assert.deepEqual(w4.taps, Array.from({ length: 6 }, (_, i) => (i % 2 === 0 ? { x: 992, y: 322 } : { x: 992, y: 296 })));
  w4.halo.stop();
});

test('S: 約束の履行週は約束の施設が最優先 (wing の約束機構)', async () => {
  // S1: 合同練習・オーディションより約束のダンスレッスンを優先する
  const w = makeWorld();
  w.halo.start({ mode: 2 });
  await ticks(w, scheduleSnap(1, { unlocked: true, joint: true, promise: true }), 1); // 合同もタブも開かずレッスンを選択
  await ticks(w, scheduleSnap(2, { unlocked: true, joint: true, promise: true }), 1); // 決定
  assert.deepEqual(w.taps, [{ x: 463, y: 467 }, 'decisionButton']);
  w.halo.stop();

  // S2: 約束週はトラブル率が高くても休まない (対照: 約束なしでは休む)
  const w2 = makeWorld();
  w2.halo.start({ mode: 2 });
  await ticks(w2, scheduleSnap(1, { promise: true, trouble: 100 }), 1); // 休まずレッスンを選択
  await ticks(w2, homeSnap(8), 1); // restPending は立っていない → 成長画面へ
  assert.deepEqual(w2.taps, [{ x: 463, y: 467 }, 'btnGrowth']);
  w2.halo.stop();
  const w2b = makeWorld();
  w2b.halo.start({ mode: 2 });
  await ticks(w2b, scheduleSnap(1, { trouble: 100 }), 1); // 戻る (back の既定座標) + restPending
  await ticks(w2b, homeSnap(8), 1); // 休む
  assert.deepEqual(w2b.taps, [{ x: 51, y: 589 }, 'btnRest']);
  w2b.halo.stop();

  // S3: ホームの約束マーカー (icon_promise_l の重なりで判定、bounds は実機 halo-05 の値)
  const homePromise = (target) => {
    const s = homeSnap(8);
    s.buttons = s.buttons.map((b) => (b.name === 'produceButton'
      ? { ...b, bounds: { x: 3.5, y: 408.5, width: 259, height: 211 } }
      : b.name === 'btnRest' ? { ...b, bounds: { x: 295.5, y: 478.5, width: 139, height: 156.5 } } : b));
    const ib = target === 'btnRest' ? { x: 300, y: 500, width: 80, height: 80 } : { x: 50, y: 430, width: 80, height: 80 };
    s.images.push({ file: 'icon_promise_l.png', center: { x: ib.x + 40, y: ib.y + 40 }, bounds: ib });
    return s;
  };
  const w3 = makeWorld();
  w3.halo.start({ mode: 2 });
  await ticks(w3, homePromise('btnRest'), 1); // 休み約束 → 休んで履行
  assert.deepEqual(w3.taps, ['btnRest']);
  w3.halo.stop();
  const w4 = makeWorld();
  w4.halo.start({ mode: 2 });
  await ticks(w4, scheduleSnap(1, { trouble: 100 }), 1); // 戻る (back の既定座標) + restPending
  await ticks(w4, homePromise('produceButton'), 1); // レッスン約束を優先し、休まない → 成長画面へ
  assert.deepEqual(w4.taps, [{ x: 51, y: 589 }, 'btnGrowth']);
  w4.halo.stop();
});

test('P: 招待の候補選択は15tickで再タップし、30tickで諦めて次へ進む', async () => {
  const F = (n, x) => IMG('images/content/characters/character_profile_footer/' + n + '.png', x, 541);
  const inv = {
    scene: { path: '/produce' },
    images: [
      IMG('produce_invitation_team_base.png'),
      F('001', 464), F('002', 598),
      IMG('produce_invitation_label_invited.png', 461, 572),
      IMG('character_profile_select_frame.png', 463, 539), // 選択は 001 (勧誘済み) から動かない
    ],
    texts: [T('櫻木 真乃（さくらぎ まの）', 617, 133), T('「ボーカルアドバイス」が獲得可能', 728, 202)],
    buttons: [BTN('inviteToTeamButton', 861, 446), BTN('closeProduceInvitationButton', 597, 446)],
  };
  const w = makeWorld();
  w.halo.start({ mode: 2, spec2000: true });
  await ticks(w, inv, 40);
  assert.deepEqual(w.taps, [
    { x: 598, y: 541 }, // 選択タップ
    { x: 598, y: 541 }, // 15tick での再タップ
    'closeProduceInvitationButton', // 諦めて全員処理済み → 終了
  ]);
  w.halo.stop();
});
