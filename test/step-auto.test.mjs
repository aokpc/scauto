// sc-step の tick 実行の検証: 実フィクスチャを台本にタップ列を確認する。
// node --test test/step-auto.test.mjs
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert';
import vm from 'node:vm';

const src = readFileSync(new URL('../shinycolors-step.user.js', import.meta.url), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
function load(name) {
  return JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
}

class El {
  constructor() { this.style = {}; this.children = []; this.textContent = ''; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}

function makeWorld() {
  const world = {
    snap: { images: [], texts: [], buttons: [] },
    taps: [],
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
  world.step = sandbox.__scStep;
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

// ホーム fixture はプロデュース目標ダイアログが開いた状態。
// ダイアログ内の一覧タイトル (全角数字) を除いたものを「ダイアログなしホーム」とする
function homeClean(home) {
  const h = clone(home);
  h.texts = h.texts.filter((t) => !/^シーズン[１２３４]/.test(t.text || ''));
  return h;
}

test('A: ホーム→成長(空)→ホーム→スケジュールで特化レッスンを選んで決定', async () => {
  const w = makeWorld();
  const home = load('step-produce-home.json');
  const homeOk = homeClean(home);
  const growth = load('step-growth.json');
  const sched = load('step-schedule.json');
  const schedDa = clone(sched);
  // ダンスレッスン (slot2) が選択済みの状態にする
  for (const img of schedDa.images) {
    if (img.file === 'action_table_action_button_decision_label.png') img.center = { x: 463, y: 479 };
  }
  w.step.config.mode = 2;
  w.step.start();
  w.snap = home; await w.tick(); // 目標ダイアログを閉じる
  w.snap = homeOk; await w.tick(); // 成長画面へ
  w.snap = growth; await w.tick(); // pt なし → 戻る
  w.snap = homeOk; await w.tick(); // プロデュースへ
  w.snap = sched; await w.tick(); // ダンスレッスンを選択
  w.snap = schedDa; await w.tick(); // 決定
  w.step.stop();
  assert.deepEqual(w.taps, [{ x: 568, y: 569 }, 'btnGrowth', { x: 51, y: 589 }, 'produceButton', { x: 463, y: 467 }, 'decisionButton']);
});

test('B: トラブル率が高いと戻って休み、ホームで btnRest', async () => {
  const w = makeWorld();
  const sched = load('step-schedule.json');
  for (const t of sched.texts) {
    if (t.center && Math.abs(t.center.x - 1024) < 40 && Math.abs(t.center.y - 180) < 40) t.text = '50';
  }
  const home = load('step-produce-home.json');
  w.step.start();
  w.snap = sched; await w.tick(); // 戻る + restPending
  w.snap = home; await w.tick(); // 目標ダイアログを閉じる
  w.snap = homeClean(home); await w.tick(); // btnRest
  w.step.stop();
  assert.deepEqual(w.taps, [{ x: 51, y: 589 }, { x: 568, y: 569 }, 'btnRest']);
});

test('C: シーズン2でファン不足 + 成功率100% → オーディション決定', async () => {
  const w = makeWorld();
  const aud = load('step-audition-tab.json');
  for (const t of aud.texts) {
    if (t.text === 'シーズン 1') t.text = 'シーズン 2';
    if (t.center && Math.abs(t.center.x - 789) < 30 && Math.abs(t.center.y - 50) < 15 && t.text === '1') t.text = '5,000';
    if (t.center && Math.abs(t.center.x - 1024) < 75 && Math.abs(t.center.y - 472) < 32) t.text = '+20000'; // ファン報酬 20,000 (S2 基準超)
  }
  w.step.start();
  w.snap = aud; await w.tick();
  w.step.stop();
  assert.deepEqual(w.taps, ['decisionButton']);
});

test('E: 休憩確認ダイアログでは OK ボタンをタップする', async () => {
  const w = makeWorld();
  const home = homeClean(load('step-produce-home.json'));
  home.texts.push({ text: '休憩確認', center: { x: 412, y: 232 } });
  w.step.start();
  w.snap = home; await w.tick();
  w.step.stop();
  assert.deepEqual(w.taps, [{ x: 657, y: 381 }]);
});

test('F: ライブ挑戦確認ダイアログでは右ボタンで挑戦する', async () => {
  const w = makeWorld();
  const home = homeClean(load('step-produce-home.json'));
  home.texts.push({ text: 'エントリーライブ挑戦確認', center: { x: 568, y: 100 } });
  w.step.start();
  w.snap = home; await w.tick();
  w.step.stop();
  assert.deepEqual(w.taps, [{ x: 657, y: 566 }]);
});

test('D: 成長で特化ステータスに最大割り振り → 習得', async () => {
  const w = makeWorld();
  const growth = load('step-growth.json');
  // 安定感 pt を 100 持っている状態にする (残高は y60 の 2 番目)
  const bal = growth.texts.filter((t) => t.center && t.center.y > 45 && t.center.y < 75 && /^[0-9]$/.test(t.text)).sort((a, b) => a.center.x - b.center.x);
  bal[1].text = '100';
  const growthPending = clone(growth);
  const bal2 = growthPending.texts.filter((t) => t.center && t.center.y > 45 && t.center.y < 75 && /^[0-9]+$/.test(t.text)).sort((a, b) => a.center.x - b.center.x);
  bal2[1].text = '100';
  // Dance＋10 行の回数を 3回 にする
  for (const t of growthPending.texts) {
    if (t.text === '0回' && t.center && Math.abs(t.center.y - 300) < 12 && t.center.x < 550) t.text = '3回';
  }
  const growthDlg = clone(growthPending);
  growthDlg.texts.push({ text: '成長確認', center: { x: 200, y: 30 } });
  w.step.config.mode = 2;
  w.step.start();
  w.snap = growth; await w.tick(); // Dance＋10 の max をタップ
  w.snap = growthPending; await w.tick(); // 習得する
  w.snap = growthDlg; await w.tick(); // 確認ダイアログで確定
  w.step.stop();
  assert.equal(w.taps.length, 3);
  assert.deepEqual(w.taps[0], { x: 516, y: 302 }); // Dance行 (左列) の maxButton
  assert.deepEqual(w.taps[1], { x: 1046, y: 589 }); // acquire_button
  assert.deepEqual(w.taps[2], { x: 657, y: 557 }); // 確認ダイアログの習得する
});

test('G: 現在値が上限に届いたら上限行とステータス行を交互に plus する (pt が尽きるまで)', async () => {
  const w = makeWorld();
  const growth = load('step-growth.json');
  const bal = growth.texts.filter((t) => t.center && t.center.y > 45 && t.center.y < 75 && /^[0-9]$/.test(t.text)).sort((a, b) => a.center.x - b.center.x);
  bal[1].text = '100'; // 安定感 100 (1 タップ 10 pt → 上限+ステータスのペア 5 回分)
  // Dance の現在値を上限 500 に届いた状態にする (x≈347, y 570-595 の数値)
  for (const t of growth.texts) {
    if (t.center && Math.abs(t.center.x - 347) < 30 && t.center.y > 565 && t.center.y < 595 && t.text === '120') t.text = '500';
  }
  w.step.config.mode = 2;
  w.step.start();
  w.snap = growth; await w.tick(); // 上限/ステータス交互に 10 回
  w.snap = growth; await w.tick(); // 習得する
  w.step.stop();
  assert.equal(w.taps.length, 11);
  const capPlus = { x: 992, y: 302 }; // Dance上限＋10 行 (右列) の plus
  const statPlus = { x: 476, y: 302 }; // Dance＋10 行 (左列) の plus
  for (let i = 0; i < 10; i++) assert.deepEqual(w.taps[i], i % 2 === 0 ? capPlus : statPlus); // 上限 → ステータスの交互
  assert.deepEqual(w.taps[10], { x: 1046, y: 589 }); // acquire_button
});

test('G2: 基準値以上の属性は pt 残量が 200 未満になったら強化をやめる (温存ルール)', async () => {
  const w = makeWorld();
  const growth = load('step-growth.json');
  const bal = growth.texts.filter((t) => t.center && t.center.y > 45 && t.center.y < 75 && /^[0-9]$/.test(t.text)).sort((a, b) => a.center.x - b.center.x);
  bal[1].text = '250'; // 安定感 250 (1 タップ 10 pt)
  // Dance の現在値と上限をどちらも基準値 1000 にする
  for (const t of growth.texts) {
    if (t.center && Math.abs(t.center.x - 347) < 30 && t.center.y > 565 && t.center.y < 595 && t.text === '120') t.text = '1000';
    if (t.center && Math.abs(t.center.x - 347) < 30 && t.center.y > 595 && t.center.y < 625 && t.text === '500') t.text = '1000';
  }
  w.step.config.mode = 2;
  w.step.start();
  w.snap = growth; await w.tick(); // 交互タップ: 残量 250 → 230 → 210 → 190 (<200) で停止 = 3 ペア
  w.snap = growth; await w.tick(); // 習得する
  w.step.stop();
  assert.equal(w.taps.length, 7);
  const capPlus = { x: 992, y: 302 };
  const statPlus = { x: 476, y: 302 };
  for (let i = 0; i < 6; i++) assert.deepEqual(w.taps[i], i % 2 === 0 ? capPlus : statPlus);
  assert.deepEqual(w.taps[6], { x: 1046, y: 589 }); // acquire_button
});

test('H: 特化が基準値に到達し pt も温存範囲 (他属性も払えない) なら割り振らず戻る', async () => {
  const w = makeWorld();
  const growth = load('step-growth.json');
  // Dance の現在値を目標値 1000 にする (pt は全属性 0 のまま)
  for (const t of growth.texts) {
    if (t.center && Math.abs(t.center.x - 347) < 30 && t.center.y > 565 && t.center.y < 595 && t.text === '120') t.text = '1000';
  }
  w.step.config.mode = 2;
  w.step.start();
  w.snap = growth; await w.tick();
  w.step.stop();
  assert.deepEqual(w.taps, [{ x: 51, y: 589 }]); // back のみ
});

test('I: スケジュールの決定が反映されないまま 30tick 経つと再試行する', async () => {
  const w = makeWorld();
  const schedDa = clone(load('step-schedule.json'));
  for (const img of schedDa.images) {
    if (img.file === 'action_table_action_button_decision_label.png') img.center = { x: 463, y: 479 };
  }
  w.step.config.mode = 2;
  w.step.start();
  w.snap = schedDa; await w.tick(); // 決定 (空振りした想定で同じ画面を出し続ける)
  assert.deepEqual(w.taps, ['decisionButton']);
  for (let i = 0; i < 28; i++) { w.snap = schedDa; await w.tick(); }
  assert.deepEqual(w.taps, ['decisionButton']); // 30tick 未満は再試行しない
  for (let i = 0; i < 7; i++) { w.snap = schedDa; await w.tick(); }
  w.step.stop();
  assert.deepEqual(w.taps, ['decisionButton', 'decisionButton']); // 30tick 経過で再タップ
});

test('J: オーディションの決定が反映されないまま 30tick 経つと再試行する', async () => {
  const w = makeWorld();
  const aud = load('step-audition-tab.json');
  for (const t of aud.texts) {
    if (t.text === 'シーズン 1') t.text = 'シーズン 2';
    if (t.center && Math.abs(t.center.x - 789) < 30 && Math.abs(t.center.y - 50) < 15 && t.text === '1') t.text = '5,000';
    if (t.center && Math.abs(t.center.x - 1024) < 75 && Math.abs(t.center.y - 472) < 32) t.text = '+20000'; // ファン報酬 20,000 (S2 基準超)
  }
  w.step.start();
  w.snap = aud; await w.tick(); // 決定
  for (let i = 0; i < 35; i++) { w.snap = aud; await w.tick(); }
  w.step.stop();
  assert.deepEqual(w.taps, ['decisionButton', 'decisionButton']);
});

test('L: ファン増加が基準以下の候補のみなら特化強化へ戻り、その週はオーディションへ行かない', async () => {
  const w = makeWorld();
  const aud = load('step-audition-tab.json'); // ファン報酬 2,000 (S2 基準 14,000 以下), 成功率 100%
  for (const t of aud.texts) {
    if (t.text === 'シーズン 1') t.text = 'シーズン 2';
    if (t.center && Math.abs(t.center.x - 789) < 30 && Math.abs(t.center.y - 50) < 15 && t.text === '1') t.text = '5,000';
  }
  const sched = load('step-schedule.json');
  for (const t of sched.texts) {
    if (t.text === 'シーズン 1') t.text = 'シーズン 2';
    if (t.center && Math.abs(t.center.x - 789) < 30 && Math.abs(t.center.y - 50) < 15 && t.text === '1') t.text = '5,000';
  }
  w.step.config.mode = 2;
  w.step.start();
  for (let i = 0; i < 6; i++) { // 走査5回 → 候補なしで戻る (候補が送られる想定で難易度を変えていく)
    w.snap = aud; await w.tick();
    for (const img of aud.images) {
      const m = /^audition_carousel_content_difficulty_base_(\d)\.png$/.exec(img.file || '');
      if (m) img.file = 'audition_carousel_content_difficulty_base_' + (parseInt(m[1], 10) + 1) + '.png';
    }
  }
  w.snap = sched; await w.tick(); // スキップ済みの週なので特化レッスンを選ぶ
  w.step.stop();
  assert.deepEqual(w.taps, ['arrowNext', 'arrowNext', 'arrowNext', 'arrowNext', 'arrowNext', { x: 116, y: 196.5 }, { x: 463, y: 467 }]);
  assert.ok(w.step.status().log.some((l) => l.msg.includes('特化強化へ戻る')), 'L: 特化強化へ戻るログ');
});

test('N1: スケジュール確認パネルが開いていたらまず閉じる (実機スナップ)', async () => {
  const w = makeWorld();
  const aud = load('step-audition-peek.json'); // スケジュール確認パネルが開いた状態 (裏のタップは効かない)
  w.step.config.mode = 2;
  w.step.start();
  w.snap = aud; await w.tick();
  w.step.stop();
  assert.deepEqual(w.taps, [{ x: 1027, y: 43 }], 'N1: 閉じるボタンを叩く');
  assert.ok(w.step.status().log.some((l) => l.msg.includes('スケジュール確認パネルを閉じる')), 'N1: パネルを閉じるログ');
});

test('N2: ヘッダー側の arrowNext は叩かず、走査を打ち切ってレッスンタブで戻る (実機スナップ)', async () => {
  const w = makeWorld();
  const aud = load('step-audition-peek.json'); // S2 / ファン 86 / 報酬 2,000 (基準以下) / arrowNext は (832,106) のヘッダー側のみ
  aud.images = aud.images.filter((i) => i.file !== 'audition_up_list_base.png'); // パネルは閉じた状態にする
  aud.buttons = aud.buttons.filter((b) => !(b.texture || '').startsWith('close_icon_button_blue'));
  w.step.config.mode = 2;
  w.step.start();
  w.snap = aud; await w.tick();
  w.snap = aud; await w.tick();
  w.step.stop();
  assert.ok(!w.taps.some((t) => t === 'arrowNext'), 'N2: arrowNext を名前で叩かない');
  assert.ok(!w.taps.some((t) => typeof t === 'object' && t.x === 832 && t.y === 106), 'N2: ヘッダー側の矢印座標を叩かない');
  assert.ok(!w.taps.some((t) => t === 'scheduleControllButton'), 'N2: scheduleControllButton (パネルを開くボタン) は叩かない');
  assert.deepEqual(w.taps, [{ x: 116, y: 196.5 }, { x: 116, y: 196.5 }], 'N2: レッスンタブで戻る (2 tick 目は遷移待ちの静かな再タップ)');
  assert.equal(w.step.status().log.filter((l) => l.msg.includes('特化強化へ戻る')).length, 1, 'N2: 特化強化へ戻るログは 1 回だけ');
  assert.equal(w.step.status().log.filter((l) => l.msg.includes('条件を満たす候補なし')).length, 0, 'N2: 候補なしログは出ない');
});

test('O: ページ送りしても候補が変わらなければ打ち切り、その週は再入場しない', async () => {
  const w = makeWorld();
  const aud = load('step-audition-tab.json');
  aud.buttons.push({ name: 'arrowNext', center: { x: 1032, y: 298 } }); // 正規のカルーセル矢印
  for (const t of aud.texts) {
    if (t.text === 'シーズン 1') t.text = 'シーズン 2';
    if (t.center && Math.abs(t.center.x - 789) < 30 && Math.abs(t.center.y - 50) < 15 && t.text === '1') t.text = '5,000';
    if (t.center && Math.abs(t.center.x - 716) < 30 && Math.abs(t.center.y - 308) < 15 && t.text === '100') t.text = '50'; // 成功率 50%
    if (t.center && Math.abs(t.center.x - 1024) < 75 && Math.abs(t.center.y - 472) < 32) t.text = '+20000'; // 報酬は基準超
  }
  assert.equal(w.step.stepState(aud).audition.successRate, 50, 'O: 前提 成功率 50%');
  assert.equal(w.step.stepState(aud).audition.fansReward, 20000, 'O: 前提 報酬 20,000');
  const sched = load('step-schedule.json');
  for (const t of sched.texts) {
    if (t.text === 'シーズン 1') t.text = 'シーズン 2';
    if (t.center && Math.abs(t.center.x - 789) < 30 && Math.abs(t.center.y - 50) < 15 && t.text === '1') t.text = '5,000';
  }
  w.step.config.mode = 2;
  w.step.start();
  w.snap = aud; await w.tick(); // 矢印を叩いて次の候補へ
  w.snap = aud; await w.tick(); // 候補が変わらない → 打ち切って戻る
  w.snap = sched; await w.tick(); // スキップ済みの週なので特化レッスンを選ぶ
  w.step.stop();
  assert.deepEqual(w.taps, [{ x: 1032, y: 298 }, { x: 116, y: 196.5 }, { x: 463, y: 467 }]);
  assert.ok(w.step.status().log.some((l) => l.msg.includes('候補が変わらない')), 'O: 打ち切りログ');
  assert.ok(w.step.status().log.some((l) => l.msg.includes('条件を満たす候補なし')), 'O: 候補なしログ');
});

test('P: カルーセル土台の高さにある arrowNext (847,295) は正規の矢印として使う (実機スナップ)', async () => {
  const w = makeWorld();
  const aud = load('step-audition-arrow.json'); // S3 / ファン 746 / 報酬 25,000 (S3 基準 65,000 以下) → 走査でページ送り
  w.step.config.mode = 2;
  w.step.start();
  w.snap = aud; await w.tick();
  w.step.stop();
  assert.deepEqual(w.taps, [{ x: 846.9, y: 295 }], 'P: 土台中心の高さの矢印を叩く');
  assert.ok(w.step.status().log.some((l) => l.msg.includes('次の候補へ (1)')), 'P: 走査ログ');
});

test('Q: ファン増加が基準ちょうど (S3 で +65,000) の候補は受ける', async () => {
  const w = makeWorld();
  const aud = load('step-audition-tab.json'); // 成功率 100%
  for (const t of aud.texts) {
    if (t.text === 'シーズン 1') t.text = 'シーズン 3';
    if (t.center && Math.abs(t.center.x - 789) < 30 && Math.abs(t.center.y - 50) < 15 && t.text === '1') t.text = '746'; // ファン未達
    if (t.center && Math.abs(t.center.x - 1024) < 75 && Math.abs(t.center.y - 472) < 32) t.text = '+65000'; // S3 基準ちょうど
  }
  assert.equal(w.step.stepState(aud).audition.fansReward, 65000, 'Q: 前提 報酬 65,000');
  w.step.config.mode = 2;
  w.step.start();
  w.snap = aud; await w.tick();
  w.step.stop();
  assert.deepEqual(w.taps, ['decisionButton'], 'Q: 基準ちょうどは決定する');
});

test('R: ロックされた候補 (出場条件未達) は決定せず、次の候補へ送る (実機スナップ)', async () => {
  const w = makeWorld();
  const aud = load('step-audition-locked.json'); // S4 / 成功率 100% / 報酬 185,000 だが ファン数50万以上 が未達
  w.step.config.mode = 2;
  w.step.start();
  w.snap = aud; await w.tick(); // ロック → 次の候補へ
  w.snap = aud; await w.tick(); // 候補が変わらない → 打ち切ってレッスンタブへ戻る
  w.step.stop();
  assert.ok(!w.taps.some((t) => t === 'decisionButton'), 'R: 決定しない');
  assert.deepEqual(w.taps, ['arrowNext', { x: 116, y: 196.5 }]);
  assert.ok(w.step.status().log.some((l) => l.msg.includes('出場条件を満たしていない')), 'R: ロックのログ');
  assert.ok(w.step.status().log.some((l) => l.msg.includes('条件を満たす候補なし')), 'R: 候補なしログ');
});

test('M: S4 はファン 100万までオーディションへ行く', async () => {
  const w = makeWorld();
  const sched = load('step-schedule.json');
  for (const t of sched.texts) {
    if (t.text === 'シーズン 1') t.text = 'シーズン 4';
    if (t.center && Math.abs(t.center.x - 789) < 30 && Math.abs(t.center.y - 50) < 15 && t.text === '1') t.text = '600,000';
  }
  w.step.config.mode = 2;
  w.step.start();
  w.snap = sched; await w.tick(); // 600,000 < 1,000,000 → オーディションタブ
  w.step.stop();
  assert.deepEqual(w.taps, [{ x: 110, y: 425 }]);

  const w2 = makeWorld();
  const sched2 = load('step-schedule.json');
  for (const t of sched2.texts) {
    if (t.text === 'シーズン 1') t.text = 'シーズン 4';
    if (t.center && Math.abs(t.center.x - 789) < 30 && Math.abs(t.center.y - 50) < 15 && t.text === '1') t.text = '1,000,000';
  }
  w2.step.config.mode = 2;
  w2.step.start();
  w2.snap = sched2; await w2.tick(); // 100万到達 → 特化レッスン
  w2.step.stop();
  assert.deepEqual(w2.taps, [{ x: 463, y: 467 }]);
});

test('K: HLUI の state / log セクション (state は差し替え、log は blog が積む)', async () => {
  const w = makeWorld();
  w.step.start();
  const tab = w.hluiTabs['sc-step'];
  assert.ok(tab, 'K: HLUI タブが作られる');
  const state = tab.content.find((n) => n.id === 'state');
  const log = tab.content.find((n) => n.id === 'log');
  assert.ok(state && Array.isArray(state.section), 'K: state セクションがある');
  assert.ok(log && Array.isArray(log.section), 'K: log セクションがある');
  assert.ok(state.section.some((n) => n.text === 'sc-step'), 'K: state に状態行が入る');
  assert.ok(log.section.some((n) => typeof n.text === 'string' && n.text.includes('開始')), 'K: blog (開始) が log に積まれる');
  const before = log.section.length;
  w.step.stop(); // 停止 の blog
  assert.ok(log.section.length > before, 'K: blog が log に積まれる');
});
