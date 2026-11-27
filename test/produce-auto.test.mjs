// sc-wing のプロデュース自動化 (W.I.N.G. フローチャート実行) の検証
// 実スナップ (test/fixtures/) と、その加工フィクスチャで画面別アクションを確認する
// node test/produce-auto.test.mjs
import assert from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../shinycolors-wing.user.js', import.meta.url), 'utf8');
const loadFixture = (name) =>
  JSON.parse(fs.readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));

class El {
  constructor() { this.style = {}; this.children = []; }
  addEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
}
const flush = async () => {
  await new Promise((r) => setTimeout(r, 2));
  await new Promise((r) => setImmediate(r));
};

function makeWorld() {
  const world = {
    // フィクスチャは全てプロデュース画面なので produce 文脈は既定で有効。
    // バトル中は実ゲームでは produce 文脈が外れるが、tick のバトル分岐は
    // ゲートより前で処理されるため、ここでは有効のままでよい
    active: new Set(['ctx:produce']),
    taps: [],
    runs: [],
    currentSnap: { images: [], texts: [], buttons: [] },
    timers: [],
  };
  const sandbox = {
    __scProbe: {
      contexts: null,
      getConsole: () => ({ log: () => {} }),
      evalConditions(conds) {
        return conds.every((c) => {
          if (c.hasContext) return world.active.has('ctx:' + c.hasContext);
          if (c.image) return world.active.has('img:' + c.image);
          return false;
        });
      },
      run(flow) { world.runs.push(flow); return Promise.resolve({ status: 'done' }); },
      tap(arg) {
        // reflectionButton のタップ失敗 (ボタンが見つからない) の再現
        if (arg === 'reflectionButton' && world.failReflection > 0) {
          world.failReflection--;
          return Promise.reject(new Error('ボタンが見つからない: reflectionButton'));
        }
        world.taps.push(arg);
        // ゲームの選択応答を模す: 施設ボタンの中心をタップしたら詳細パネル
        // (action_table_base_N / place_categories bg) がその施設に切り替わる。
        // world.noSelectTimes > 0 の間は切り替わらない (タップが効かなかった再現)。
        if (arg && typeof arg.x === 'number' && !(world.noSelectTimes > 0)) {
          const imgs = world.currentSnap.images || [];
          const btn = imgs.find((im) => /^action_table_action_button_(\d+)_no_gauge\.png$/.test(im.file || '') &&
            im.center && Math.abs(im.center.x - arg.x) < 30 && Math.abs(im.center.y - arg.y) < 60);
          if (btn) {
            const n = btn.file.match(/_(\d+)_no_gauge/)[1];
            for (const im of imgs) {
              if (/^action_table_base_\d+\.png$/.test(im.file || '')) im.file = 'action_table_base_' + n + '.png';
              else if (/produce_place_categories\/bg\/\d+\.png$/.test(im.file || ''))
                im.file = 'images/content/produce_place_categories/bg/' + String(n).padStart(5, '0') + '.png';
            }
          }
        } else if (arg && typeof arg.x === 'number' && world.noSelectTimes > 0) {
          const imgs = world.currentSnap.images || [];
          const isFac = imgs.some((im) => /^action_table_action_button_\d+_no_gauge\.png$/.test(im.file || '') &&
            im.center && Math.abs(im.center.x - arg.x) < 30 && Math.abs(im.center.y - arg.y) < 60);
          if (isFac) world.noSelectTimes--;
        }
        return Promise.resolve({ changed: true });
      },
      snapshotWithTree() { return world.currentSnap; },
      snapshot() { return world.currentSnap; },
    },
    document: {
      body: new El(),
      createElement: () => new El(),
      addEventListener() {},
    },
    setInterval() { return 1; },
    clearInterval() {},
    setTimeout(fn, ms) { world.timers.push({ fn, ms }); return world.timers.length; },
    clearTimeout() {},
    Date, console,
  };
  // sc-battle のスタブ (wing の tick がバトル中に battleUtil.mode を代入する)
  world.battle = { battleUtil: { mode: 2 } };
  sandbox.__scBattle = world.battle;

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
  // シナリオは特化 dance (mode=2) 前提で書かれている。ファイル側の既定値に
  // 依存しないようここで明示する (個別シナリオは start({ mode }) で上書き可)
  sandbox.__scWing.config.mode = 2;
  // 閾値テーブルもファイル既定値に依存しないよう明示する (mode と同じ方針)
  sandbox.__scWing.config.modeTarget = { 1: 150, 2: 250, 3: 300, 4: 350 };
  sandbox.__scWing.config.mentalTarget = { 1: 150, 2: 250, 3: 300, 4: 350 };
  sandbox.__scWing.config.auditionMental = { 1: 150, 2: 250, 3: 300, 4: 350 };
  world.auto = sandbox.__scWing;
  world.status = () => sandbox.__scWing.status();
  // while ループ方式: poll スリープ (pollMs=700) を 1 つ解放すると 1 tick
  // 進む。tick 内の sleep (施設確認 400ms / 決定後 2000ms 等) は全て解放して
  // tick の完了まで進める (poll スリープだけは次の tick 用に残す)。
  world.tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      const pi = world.timers.findIndex((t) => t.ms === 700);
      if (pi >= 0) { const [t] = world.timers.splice(pi, 1); t.fn(); }
      for (let r = 0; r < 100; r++) {
        await flush();
        const others = world.timers.filter((t) => t.ms !== 700);
        if (!others.length) break;
        world.timers = world.timers.filter((t) => t.ms === 700);
        others.forEach((t) => t.fn());
      }
      await flush();
    }
  };
  return world;
}

// A. ホーム: produceButton を押し、snap が保持されて state がマージされる
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-home.json');
  await w.tick(1);
  assert.deepEqual(w.taps, ['produceButton'], 'A: ホームではプロデュース開始');
  assert.deepEqual(w.status().produceSnaps, ['home'], 'A: home snap が保持される');
  assert.equal(w.status().produceState.fans, 1, 'A: マージ state でファン数が分かる');
  assert.deepEqual(w.status().produceState.trend, ['da', 'vo', 'vi']);
  console.log('ok A: ホーム');
}

// B. スケジュール: 特化 50 < modeTarget 150 → 特化レッスン → 決定。
//    サポートは dance 2 / radio 2 の同数なので必要度 (mode 優先) で決まる。
//    連続実行はガードされる
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-schedule.json');
  await w.tick(1);
  assert.equal(w.taps.length, 2, 'B: 施設タップ + 決定');
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps[0], dance.center, 'B: danceLesson の中心');
  assert.equal(w.taps[1], 'decisionButton', 'B: 決定ボタン');
  await w.tick(2);
  assert.equal(w.taps.length, 2, 'B: 遷移待ちガードで連続実行しない');
  console.log('ok B: スケジュール (特化レッスン)');
}

// C. スケジュール + 流行 (特化 da が1位) でもメンタル 50 <= 目標 100 → オデに行かずラジオ
{
  const w = makeWorld();
  w.auto.start();
  const snap = loadFixture('produce-schedule.json');
  snap.images.push({
    file: 'produce_top_trend_da_vo_vi.png',
    path: '(render-hook root)/0/0/0/0/0/2/4/2',
    center: { x: 1006, y: 515 }, bounds: { x: 0, y: 0, width: 0, height: 0 },
  });
  w.currentSnap = snap;
  await w.tick(1);
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps, [dance.center, 'decisionButton'],
    'C: メンタル不足なら流行1位でもオーディションに行かない');
  console.log('ok C: メンタル不足でオデ回避');
}

// C2. シーズン1は攻略情報に合わせて、流行1位・メンタル条件を満たしても
//     オーディションに行かない (施設に進む)
{
  const w = makeWorld();
  w.auto.start();
  const snap = loadFixture('produce-schedule.json');
  snap.images.push({
    file: 'produce_top_trend_da_vo_vi.png',
    path: '(render-hook root)/0/0/0/0/0/2/4/2',
    center: { x: 1006, y: 515 }, bounds: { x: 0, y: 0, width: 0, height: 0 },
  });
  snap.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/5/2').text = '150';
  w.currentSnap = snap;
  await w.tick(1);
  assert.ok(!w.taps.some((t) => t && t.x === 114 && t.y === 420), 'C2: シーズン1はオデタブへ行かない');
  assert.equal(w.taps[1], 'decisionButton', 'C2: 施設を実行する');
  console.log('ok C2: シーズン1はオデに行かない');
}

// C3. シーズン2・メンタル300: オデ条件 (250) を超えるので行ける
{
  const w = makeWorld();
  w.auto.start();
  const snap = loadFixture('produce-schedule.json');
  snap.images.push({
    file: 'produce_top_trend_da_vo_vi.png',
    path: '(render-hook root)/0/0/0/0/0/2/4/2',
    center: { x: 1006, y: 515 }, bounds: { x: 0, y: 0, width: 0, height: 0 },
  });
  snap.texts.find((t) => t.text === 'シーズン 1').text = 'シーズン 2';
  snap.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/5/2').text = '300';
  w.currentSnap = snap;
  await w.tick(1);
  assert.deepEqual(w.taps, [{ x: 114, y: 420 }], 'C3: auditionMental (250) で判定する');
  console.log('ok C3: オデ条件は分離した閾値');
}

// D. オーディション: 対象 (未開放を除く最高レベル Lv3) が画面外 → arrowNext で送る
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-audition.json');
  await w.tick(1);
  assert.deepEqual(w.taps, ['arrowNext'], 'D: 対象が画面外ならカルーセルを送る');
  console.log('ok D: カルーセル送り');
}

// E. オーディション: 対象が表示中なら決定で出場し、今週は二度と入らない
{
  const shiftEntry = (snap, idx, dx) => {
    const prefix = '(render-hook root)/0/0/0/0/0/1/1/0/' + idx;
    for (const list of [snap.texts, snap.images, snap.buttons]) {
      for (const e of list || []) {
        if (e.path && e.path.indexOf(prefix + '/') === 0) {
          if (e.center) e.center.x += dx;
          if (e.bounds) e.bounds.x += dx;
        }
      }
    }
  };
  const w = makeWorld();
  w.auto.start();
  const snap = loadFixture('produce-audition.json');
  const b0 = snap.images.find((im) => im.file.endsWith('banner/001.jpg'));
  const b2 = snap.images.find((im) => im.file.endsWith('banner/003.jpg'));
  const dx = b0.center.x - b2.center.x;
  shiftEntry(snap, 2, dx);   // Lv3 (未開放を除く最高) を表示位置へ
  shiftEntry(snap, 0, -dx);  // Lv1 を画面外へ
  w.currentSnap = snap;
  await w.tick(1);
  assert.deepEqual(w.taps, ['decisionButton'], 'E: 表示中の対象に決定で出場');
  await w.tick(3);
  assert.deepEqual(w.taps, ['decisionButton'], 'E: 出場済みの週は再入場しない');
  console.log('ok E: オーディション出場');
}

// E2. オーディション: 未開放 (banner4 Lv5) が表示中でも選ばず、カルーセルを送る
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-audition2.json'); // banner4 が表示中だが未開放
  await w.tick(1);
  assert.deepEqual(w.taps, ['arrowNext'], 'E2: 未開放は表示中でも決定しない');
  console.log('ok E2: 未開放をスキップ');
}

// F. トラブル率 15% → スケジュールで戻り、ホームで休む
{
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/5/1').text = '15';
  w.currentSnap = sched;
  await w.tick(1);
  assert.deepEqual(w.taps, [{ x: 51, y: 589 }], 'F: back_button で戻る');
  w.currentSnap = loadFixture('produce-home.json');
  await w.tick(3);
  assert.deepEqual(w.taps.filter((t) => t === 'btnRest'), ['btnRest'], 'F: ホームで休む');
  console.log('ok F: 休む');
}

// G. スキルボード: SP 0 では取得できるものが無く、戻る
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-skillboard.json');
  await w.tick(1);
  assert.deepEqual(w.taps, ['zoomOutButton'], 'G: ボードに入ったらまず縮小する');
  await w.tick(3);
  assert.deepEqual(w.taps, ['zoomOutButton', 'backButton'], 'G: 取得できるパネルが無ければ戻る');
  console.log('ok G: スキルボード (戻る)');
}

// H. スキルボード: SP 50 + ロック解除済みの limit パネルがあればそれを取る
{
  const w = makeWorld();
  w.auto.start();
  const snap = loadFixture('produce-skillboard.json');
  snap.texts.find((t) => t.path === '(render-hook root)/1/0/1/3').text = '50';
  const limitIcon = snap.images.find((im) => /^limit_break_skills\/icon\/\d+\.png$/.test(im.file));
  const panelPrefix = limitIcon.path.slice(0, limitIcon.path.lastIndexOf('/'));
  // 対象パネル以外の全パネルにロック画像を合成して候補を1つに絞る
  const bases = snap.images.filter((im) => /^skill_panel_base/.test(im.file));
  for (const b of bases) {
    const pp = b.path.slice(0, b.path.lastIndexOf('/')) === b.path ? b.path : b.path;
    if (pp === panelPrefix) continue;
    snap.images.push({
      file: 'skill_panel_lock.png', path: pp + '/99',
      center: b.center, bounds: b.bounds,
    });
  }
  // 対象パネルのロックを外す
  snap.images = snap.images.filter((im) =>
    !(im.path.indexOf(panelPrefix + '/') === 0 && /^skill_panel_lock/.test(im.file)));
  const baseImg = snap.images.find((im) => im.path === panelPrefix && /^skill_panel_base/.test(im.file));
  // 対象パネルを開放可能 (white) にする。gray のままでは前提未達として
  // 候補から外れる (開放不可パネルを叩き続けるバグの修正で変更)。
  snap.images = snap.images.filter((im) =>
    !(im.file === 'layer_skill_panel_gray.png' &&
      Math.abs(im.center.x - baseImg.center.x) < 5 && Math.abs(im.center.y - baseImg.center.y) < 5));
  snap.images.push({
    file: 'layer_skill_panel_white.png', path: panelPrefix + '/98',
    center: baseImg.center, bounds: baseImg.bounds,
  });
  w.currentSnap = snap;
  await w.tick(4); // 1 tick 目は縮小、間隔を空けてパネル選択
  assert.deepEqual(w.taps, ['zoomOutButton', baseImg.center], 'H: 縮小してから候補パネルの中心をタップ');
  console.log('ok H: スキルボード (取得)');
}

// I. SP が貯まっている週はホームから振り返りへ行く
{
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/6/1').text = '60';
  w.currentSnap = sched;
  await w.tick(1); // スケジュールで SP=60 が state に入る (施設実行も走る)
  w.currentSnap = loadFixture('produce-home.json');
  await w.tick(3);
  assert.ok(w.taps.includes('reflectionButton'), 'I: SP 60 → 振り返りへ');
  assert.ok(!w.taps.includes('produceButton'), 'I: この週はスケジュールへ直行しない');
  console.log('ok I: 振り返りへ');
}

// J. スキルボード: パネル選択中 (acquireButton 表示) なら習得する
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-skillboard2.json'); // パネル選択済み・SP 45
  await w.tick(1);
  assert.deepEqual(w.taps, ['acquireButton'], 'J: 習得するボタンを押す');
  console.log('ok J: 習得する');
}

// K. 忘れるスキル選択ダイアログ: メンタルキュアを最優先で忘れる
//    (fixture の行は Vo / Da / Vi アピール + メンタルキュアI (4行目))
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-skillboard3.json');
  await w.tick(1);
  assert.deepEqual(w.taps, [{ x: 773, y: 484 }], 'K: メンタルキュアの selectButton');
  console.log('ok K: 忘れるスキル (メンタルキュア最優先)');
}

// K2. mode=1 (vocal) でもメンタルキュアが最優先
{
  const w = makeWorld();
  w.auto.start({ mode: 1 });
  w.currentSnap = loadFixture('produce-skillboard3.json');
  await w.tick(1);
  assert.deepEqual(w.taps, [{ x: 773, y: 484 }], 'K2: メンタルキュアの selectButton');
  console.log('ok K2: 忘れるスキル (mode=1 でもメンタルキュア)');
}

// K3. メンタルキュアが無ければ従来どおり mode 以外の属性を選ぶ (mode=2 → Vocal)
{
  const w = makeWorld();
  w.auto.start();
  const snap = loadFixture('produce-skillboard3.json');
  snap.texts = snap.texts.filter((t) => !String(t.text || '').includes('メンタルキュア'));
  w.currentSnap = snap;
  await w.tick(1);
  assert.deepEqual(w.taps, [{ x: 773, y: 118 }], 'K3: mode 以外 (Vocal) の selectButton');
  console.log('ok K3: 忘れるスキル (メンタルキュア無し)');
}

// L. ガイダンス (残り1週・ファン未達): ホームでは to_audition ボタンに従う
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-home-guidance.json');
  await w.tick(1);
  assert.deepEqual(w.taps, [{ x: 568, y: 494 }], 'L: ガイダンスのボタンを押す');
  assert.ok(!w.taps.includes('produceButton'), 'L: 通常フローには進まない');
  console.log('ok L: ガイダンス (ホーム)');
}

// M. ガイダンス: オーディション画面では to_reflection ボタンに従う
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-audition-guidance.json');
  await w.tick(1);
  assert.deepEqual(w.taps, [{ x: 568, y: 494 }], 'M: ガイダンスのボタンを押す');
  assert.ok(!w.taps.includes('arrowNext'), 'M: カルーセル操作より優先');
  console.log('ok M: ガイダンス (オーディション)');
}

// N. 残り1週・ファン未達でもスケジュールでは強制しない
//    (強制イベント = ガイダンスに乗る。L/M で検証。ここでは通常フローを確認)
{
  const w = makeWorld();
  w.auto.start();
  const home = loadFixture('produce-home.json');
  for (const im of home.images) {
    if (im.file === 'text_week_8.png') im.file = 'text_week_1.png';
  }
  w.currentSnap = home;
  await w.tick(1);
  assert.deepEqual(w.taps, ['produceButton'], 'N: ホームでは通常どおり開始');
  const sched = loadFixture('produce-schedule.json'); // メンタル 50 (オデ条件以下)
  for (const im of sched.images) {
    if (im.file === 'text_week_8.png') im.file = 'text_week_1.png'; // ヘッダーは全画面共通
  }
  w.currentSnap = sched;
  await w.tick(3);
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps[1], dance.center, 'N: スケジュールでは通常フロー (施設選択)');
  assert.ok(!w.taps.some((t) => t && t.x === 114 && t.y === 420), 'N: オーディションタブへは行かない');
  console.log('ok N: 残り1週でもスケジュールは通常フロー');
}

// O. オーディション前に、このタブの振り返りボタンでスキル取得 (SP が貯まっている場合)
//    スケジュール → オデタブ → 振り返りボタン → ボード → 戻る → オーディション選択へ
{
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.images.push({
    file: 'produce_top_trend_da_vo_vi.png',
    path: '(render-hook root)/0/0/0/0/0/2/4/2',
    center: { x: 1006, y: 515 }, bounds: { x: 0, y: 0, width: 0, height: 0 },
  });
  sched.texts.find((t) => t.text === 'シーズン 1').text = 'シーズン 2'; // S1 はオデに行かないので S2 で検証
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/5/2').text = '300';
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/6/1').text = '60';
  // オデタブ側のパネル SP も実機では同じ現在値を持つので揃える
  const audSnap = () => {
    const a = loadFixture('produce-audition.json');
    a.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/1/3/6/1').text = '60';
    return a;
  };
  w.currentSnap = sched;
  await w.tick(1);
  assert.deepEqual(w.taps, [{ x: 114, y: 420 }], 'O: まずオーディションタブへ (寄り道しない)');
  w.currentSnap = audSnap();
  await w.tick(3);
  assert.equal(w.taps[1], 'skillBoardControllButton', 'O: オデタブの振り返りボタンでスキル取得');
  w.currentSnap = loadFixture('produce-skillboard.json'); // SP 0 → 取得なしで戻る
  await w.tick(6); // 縮小 → 間隔 → 戻る
  assert.ok(w.taps.includes('zoomOutButton'), 'O: ボードではまず縮小する');
  assert.ok(w.taps.includes('backButton'), 'O: ボードから戻る');
  w.currentSnap = audSnap();
  await w.tick(3);
  assert.equal(w.taps[w.taps.length - 1], 'arrowNext', 'O: 取得後はオーディション選択へ');
  console.log('ok O: オデ前のスキル取得 (オデタブの振り返りボタン)');
}

// P. ファンのペースが不足していても雑誌には行かない (ファンはオーディションから)
//    旧仕様なら magazineWork を選ぶ条件 (S4・ノルマ残り 90000 / 残り8週) で特化レッスンになる
{
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.texts.find((t) => t.text === 'シーズン 1').text = 'シーズン 4';
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/1/0/0/4').text = '90000'; // ヘッダー = ノルマまでの残り
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/5/2').text = '500'; // メンタル (ラジオ閾値 450 以上)
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/6/1').text = '60'; // SP (トーク閾値 50 以上)
  w.currentSnap = sched;
  await w.tick(1);
  const facs = w.status().produceState.facilities;
  const dance = facs.find((f) => f.name === 'danceLesson');
  const magazine = facs.find((f) => f.name === 'magazineWork');
  assert.equal(w.status().produceState.fansToQuota, 90000, 'P: 前提 (ノルマ残り 90000)');
  assert.deepEqual(w.taps[0], dance.center, 'P: 特化レッスン (dance) を選ぶ');
  assert.notDeepEqual(w.taps[0], magazine.center, 'P: 雑誌には行かない');
  assert.equal(w.taps[1], 'decisionButton', 'P: 決定ボタン');
  console.log('ok P: 雑誌には行かない');
}

// R. ノルマ達成済みなら、流行1位・メンタル条件を満たしてもオーディションに行かない
{
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.images.push({
    file: 'produce_top_trend_da_vo_vi.png',
    path: '(render-hook root)/0/0/0/0/0/2/4/2',
    center: { x: 1006, y: 515 }, bounds: { x: 0, y: 0, width: 0, height: 0 },
  });
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/1/0/0/4').text = '0'; // ヘッダー = ノルマまでの残り 0
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/5/2').text = '150'; // メンタル (条件クリア)
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/6/1').text = '60'; // SP
  w.currentSnap = sched;
  await w.tick(1);
  assert.equal(w.status().produceState.fansToQuota, 0, 'R: 前提 (ノルマ達成済み)');
  assert.ok(!w.taps.some((t) => t && t.x === 114 && t.y === 420), 'R: オーディションタブへは行かない');
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps[0], dance.center, 'R: 特化レッスンを選ぶ');
  assert.equal(w.taps[1], 'decisionButton', 'R: 決定ボタン');
  console.log('ok R: ノルマ達成済みはオデに行かない');
}

// S. 決勝期間: produceButton の前に振り返り。バトルを挟んで次のステージでも
//    再度振り返る (振り返り済みフラグはバトル開始でリセットされる)
{
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/6/1').text = '60'; // SP 60
  w.currentSnap = sched;
  await w.tick(1); // SP=60 が state に入る
  w.taps.length = 0;
  w.currentSnap = loadFixture('produce-home-semifinal.json'); // 実物の準決勝ホーム
  await w.tick(4);
  assert.deepEqual(w.taps, ['reflectionButton'], 'S: 準決勝前に振り返り');
  await w.tick(4);
  assert.deepEqual(w.taps, ['reflectionButton', 'produceButton'], 'S: 振り返りの次は準決勝へ');
  w.active.add('ctx:battle');
  await w.tick(1); // 準決勝バトル: 振り返り済みフラグがリセットされる
  w.active.delete('ctx:battle');
  w.currentSnap = loadFixture('produce-audition-final.json'); // 決勝タグ
  await w.tick(1); // クールダウンは消化済みなので即振り返る
  assert.deepEqual(w.taps, ['reflectionButton', 'produceButton', 'reflectionButton'],
    'S: 決勝では再度振り返る (バトルでリセット)');
  await w.tick(3);
  assert.equal(w.taps[3], 'produceButton', 'S: 振り返りの次は決勝へ');
  console.log('ok S: 決勝/準決勝前に振り返り');
}

// S2. 準決勝でも決勝タグ (tag_final/text_final) が付く場合でも、バトルを
//     挟めば決勝で再度振り返る (ステージ名キー時代の不具合の回帰防止)
{
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/6/1').text = '60'; // SP 60
  w.currentSnap = sched;
  await w.tick(1); // SP=60 が state に入る
  w.taps.length = 0;
  w.currentSnap = loadFixture('produce-audition-final.json'); // 準決勝だが決勝タグ
  await w.tick(4);
  assert.deepEqual(w.taps, ['reflectionButton'], 'S2: 準決勝 (決勝タグ) 前に振り返り');
  await w.tick(4);
  assert.deepEqual(w.taps, ['reflectionButton', 'produceButton'], 'S2: 振り返りの次は準決勝へ');
  w.active.add('ctx:battle');
  await w.tick(1); // 準決勝バトル
  w.active.delete('ctx:battle');
  w.currentSnap = loadFixture('produce-audition-final.json'); // 決勝
  await w.tick(1);
  assert.deepEqual(w.taps, ['reflectionButton', 'produceButton', 'reflectionButton'],
    'S2: 決勝でも再度振り返る (タグが同一でもバトルでリセット)');
  console.log('ok S2: 同一タグでも決勝前に振り返り');
}

// S3. 決勝期間の振り返りタップが失敗 (ボタンが見つからない) したら、
//     フラグを立てずに入場もしない。次 tick で振り返りを再試行する
{
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/6/1').text = '60'; // SP 60
  w.currentSnap = sched;
  await w.tick(1); // SP=60 が state に入る
  w.taps.length = 0;
  w.failReflection = 1;
  w.currentSnap = loadFixture('produce-home-semifinal.json');
  await w.tick(4);
  assert.deepEqual(w.taps, [], 'S3: タップ失敗時は入場しない');
  assert.equal(w.auto.produce.finalsReflected, false, 'S3: フラグは立てない');
  await w.tick(4);
  assert.deepEqual(w.taps, ['reflectionButton'], 'S3: 次 tick で振り返りを再試行');
  assert.equal(w.auto.produce.finalsReflected, true, 'S3: 成功後にフラグ');
  console.log('ok S3: 振り返りタップ失敗時は再試行');
}

// T. 特化 (dance) が流行1位でない週はオーディションに行かない
//    (Vo1位・Da2位 / Da3位 のどちらでも、メンタル・ノルマ条件を満たしても行かない)
//    ※ シーズン2で検証する (シーズン1は別途 C2 で検証)
for (const [label, trendFile] of [['Da2位', 'produce_top_trend_vo_da_vi.png'], ['Da3位', 'produce_top_trend_vo_vi_da.png']]) {
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.images.push({
    file: trendFile,
    path: '(render-hook root)/0/0/0/0/0/2/4/2',
    center: { x: 1006, y: 515 }, bounds: { x: 0, y: 0, width: 0, height: 0 },
  });
  sched.texts.find((t) => t.text === 'シーズン 1').text = 'シーズン 2';
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/5/2').text = '300'; // メンタル (条件クリア)
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/6/1').text = '60'; // SP
  w.currentSnap = sched;
  await w.tick(1);
  assert.ok(!w.taps.some((t) => t && t.x === 114 && t.y === 420), 'T(' + label + '): オーディションタブへは行かない');
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps[0], dance.center, 'T(' + label + '): 特化レッスンを選ぶ');
  console.log('ok T: 特化が流行1位でない週はオデに行かない (' + label + ')');
}

// U. 施設候補の中ではサポートが配置されている施設を優先する
//    fixture の配置: danceLesson に 2 人、radioWork に 2 人、talkWork に 0 人
{
  // U1: SP 不足 (トーク候補) でも、トークにサポートがおらず特化レッスンに
  //     いればレッスンを優先する
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/5/2').text = '150'; // メンタル十分
  // SP は 0 のまま (トーク候補が立つ)
  w.currentSnap = sched;
  await w.tick(1);
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps[0], dance.center, 'U1: サポートのいる特化レッスンを優先');
  console.log('ok U1: サポート優先 (SP候補より)');
}
{
  // U2: 特化が modeTarget 到達済みでメンタル不足なら、サポート同数で
  //     必要度順 (ラジオ) が勝つ
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/6/1').text = '60'; // SP 十分
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/3/2').text = '150'; // 特化は modeTarget 到達
  // メンタルは 50 のまま (ラジオが必要度先頭)
  w.currentSnap = sched;
  await w.tick(1);
  const radio = w.status().produceState.facilities.find((f) => f.name === 'radioWork');
  assert.deepEqual(w.taps[0], radio.center, 'U2: 両方にいれば必要度順');
  console.log('ok U2: サポート同士なら必要度順');
}
{
  // U3: どこにもサポートがいなければ必要度順の先頭 (特化: modeTarget 未達)
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  for (const im of sched.images) {
    if (/icon_circle\/\d+\.png$/.test(im.file || '')) im.center = { x: -5000, y: -5000 };
  }
  w.currentSnap = sched;
  await w.tick(1);
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps[0], dance.center, 'U3: サポートなしなら必要度順');
  console.log('ok U3: サポートなしは必要度順');
}

// V. start > stop > start で produce が沈黙しない (lastActTick の錨ずれ回帰)
// start() は S.ticks を 0 に戻す。Produce.lastActTick が前回値のままだと、
// 再開後に ticks が追いつくまで produce.tick が毎回早期 return してしまう。
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-home.json');
  await w.tick(20); // 何度か行動して lastActTick を大きな値まで進める
  const tapsBefore = w.taps.length;
  assert.ok(tapsBefore >= 3, 'V: 前半で複数回行動している');
  w.auto.stop();
  w.auto.start(); // S.ticks = 0 にリセットされる
  await w.tick(4);
  assert.ok(w.taps.length > tapsBefore,
    'V: 再開直後から produce が再び行動する (沈黙しない)');
  console.log('ok V: 再開後に produce が沈黙しない');
}

// W. 実ボード (skillboard4): 開放可能な white パネルだけを叩き、依存グラフを保存する
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-skillboard4.json'); // 実スナップ (SP 211)
  await w.tick(4); // 1 tick 目は縮小、間隔を空けてパネル選択
  const board = w.status().produceState.skillBoard;
  assert.equal(board.panels.length, 60, 'W: パネル 60 枚');
  const states = { acquired: 0, ready: 0, blocked: 0 };
  for (const p of board.panels) states[p.state]++;
  assert.deepEqual(states, { acquired: 1, ready: 7, blocked: 52 },
    'W: 状態内訳 (取得済み1 / 開放可能7 / 前提未達52)');
  const root = board.panels.find((p) => p.id === 'g0:0');
  assert.equal(root.state, 'acquired', 'W: チェーン0の根 (641,194) は取得済み');
  // 候補は white の limit (g0:1) が最優先。gray や取得済みは叩かない
  const target = board.panels.find((p) => p.id === 'g0:1');
  assert.equal(target.state, 'ready', 'W: g0:1 は開放可能');
  assert.deepEqual(w.taps, ['zoomOutButton', target.center],
    'W: 縮小してから開放可能なパネルの中心をタップ');
  // 依存グラフがクラスに保存される
  assert.deepEqual(w.status().skillTree, { panels: 60, edges: 108 },
    'W: skillTree サマリ (60 ノード / 108 辺)');
  const tree = w.auto.produce.skillTree;
  assert.deepEqual([...tree.edges['g0:0']].sort(), ['g0:1', 'g0:4'],
    'W: g0:0 の隣接 (縦 g0:1 / 斜め g0:4)');
  assert.equal(tree.nodes.find((n) => n.id === 'g0:0').state, 'acquired');
  console.log('ok W: 実ボード (white のみ取得 + 依存グラフ)');
}

// X. knownSp はステータス側を優先する (ボード SP の固定で振り返りに行けない回帰)
{
  const w = makeWorld();
  const produce = w.auto.produce;
  assert.equal(produce.knownSp({ status: { sp: 80 }, skillBoard: { sp: 10 } }), 80,
    'X: ステータス SP が新しい値として優先される');
  assert.equal(produce.knownSp({ status: null, skillBoard: { sp: 10 } }), 10,
    'X: ステータスが無ければボード SP にフォールバック');
  assert.equal(produce.knownSp({ status: null, skillBoard: null }), null,
    'X: どちらも無ければ null');
  console.log('ok X: knownSp の優先順位');
}

// Y. 縮小後の実ボード (skillboard5): 全パネルが画面内に収まり、依存グラフも同じになる
{
  const w = makeWorld();
  const st = w.auto.produce.produceState(loadFixture('produce-skillboard5.json'));
  assert.equal(st.skillBoard.panels.length, 60, 'Y: パネル 60 枚');
  assert.ok(st.skillBoard.panels.every((p) => p.onScreen),
    'Y: 縮小後は全パネルが画面内');
  const states = { acquired: 0, ready: 0, blocked: 0 };
  for (const p of st.skillBoard.panels) states[p.state]++;
  assert.deepEqual(states, { acquired: 5, ready: 12, blocked: 43 },
    'Y: 状態内訳 (skillboard4 から取得が進んだ状態)');
  const tree = w.auto.produce.buildSkillTree(st.skillBoard);
  const edgeCount = Object.values(tree.edges).reduce((a, e) => a + e.length, 0) / 2;
  assert.equal(edgeCount, 108, 'Y: 縮小表示でも辺は 108 本 (倍率正規化)');
  assert.deepEqual([...tree.edges['g0:0']].sort(), ['g0:1', 'g0:4'],
    'Y: g0:0 の隣接は skillboard4 と一致');
  console.log('ok Y: 縮小後の実ボード (全画面内 + グラフ一致)');
}

// Z. 約束の履行週は対象施設が最優先 (メンタル不足のラジオに負けない)
{
  const w = makeWorld();
  w.auto.start();
  // 実 fixture: 約束はダンスレッスン、メンタル 81 < 目標 150 (従来は radioWork が選ばれた)
  w.currentSnap = loadFixture('produce-schedule-promise.json');
  await w.tick(1);
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps, [dance.center, 'decisionButton'],
    'Z: 約束のダンスレッスンを実行する (ラジオに行かない)');
  console.log('ok Z: 約束がラジオに優先');
}

// Z2. 約束が雑誌でも履行する / 約束が無ければ従来どおりラジオ
{
  const w = makeWorld();
  const facs = ['vocalLesson', 'danceLesson', 'visualLesson', 'radioWork', 'talkWork', 'magazineWork']
    .map((name) => ({ name, supports: [] }));
  const st = { season: 2, status: { me: 10, sp: 10 }, facilities: facs, promise: null };
  assert.equal(w.auto.produce.decideFacilityName(st), 'radioWork',
    'Z2: 約束なし + メンタル不足 → ラジオ');
  st.promise = { target: 'magazineWork', screen: 'schedule' };
  assert.equal(w.auto.produce.decideFacilityName(st), 'magazineWork',
    'Z2: 約束が雑誌なら「雑誌に行かない」ルールより履行が優先');
  st.promise = { target: 'produceButton', screen: 'home' };
  assert.equal(w.auto.produce.decideFacilityName(st), 'radioWork',
    'Z2: ホーム側の約束 target (ボタン名) は施設選考に使わない');
  console.log('ok Z2: 約束の優先範囲');
}

// AA. 約束の提案判断は Produce 側: お休みは無条件で受け、トラブル率 > 0 で断り、
// それ以外は特化ジャンルの約束だけ受ける (特化は mode=2 ダンスで検証)
{
  const choiceBtn = (text, x) => ({
    name: null, id: 'path:x', texture: 'images/event/select_frame/frame.png',
    labels: [text], center: { x, y: 300 }, path: '(render-hook root)/0/0/0/0/6/1/' + x,
  });
  const commuSnap = (texts) => ({
    buttons: [choiceBtn('いいよ', 400), choiceBtn('やめておく', 700)],
    images: [], texts: texts || [],
  });
  // トラブル率 > 0 → 「いいよ」でない方をタップして断る
  const w1 = makeWorld();
  w1.auto.produce.state = { troubleRate: 3 };
  assert.equal(await w1.auto.produce.promiseAction(commuSnap()), true, 'AA1: 断る');
  assert.deepEqual(w1.taps, [{ x: 700, y: 300 }], 'AA1: 断る選択肢をタップ');
  assert.deepEqual(w1.runs, [], 'AA1: いいよは押さない');
  // トラブル率 0 でも、特化ジャンルを含まない提案は断る
  const w2 = makeWorld();
  w2.auto.produce.state = { troubleRate: 0 };
  assert.equal(await w2.auto.produce.promiseAction(commuSnap()), true, 'AA2: 特化でなければ断る');
  assert.deepEqual(w2.taps, [{ x: 700, y: 300 }], 'AA2: 断る選択肢をタップ');
  assert.deepEqual(w2.runs, [], 'AA2: いいよは押さない');
  // トラブル率不明 (状態なし) でも、特化でなければ断る
  const w3 = makeWorld();
  assert.equal(await w3.auto.produce.promiseAction(commuSnap()), true, 'AA3: 特化でなければ断る');
  assert.deepEqual(w3.taps, [{ x: 700, y: 300 }], 'AA3: 断る選択肢をタップ');
  assert.deepEqual(w3.runs, [], 'AA3: いいよは押さない');
  // 特化ジャンル (ダンス) の提案は受ける
  const w4 = makeWorld();
  w4.auto.produce.state = { troubleRate: 0 };
  assert.equal(await w4.auto.produce.promiseAction(commuSnap([{ text: '今度のダンスレッスンに付き合ってほしい' }])), true, 'AA4: 特化なら受ける');
  assert.deepEqual(w4.runs, [[{ tapText: 'いいよ' }]], 'AA4: いいよをタップ');
  assert.deepEqual(w4.taps, [], 'AA4: 選択肢は直接押さない');
  // お休みの提案はトラブル率 > 0 でも無条件で受ける
  const w5 = makeWorld();
  w5.auto.produce.state = { troubleRate: 3 };
  assert.equal(await w5.auto.produce.promiseAction(commuSnap([{ text: '来週はお休みしたい' }])), true, 'AA5: お休みは無条件で受ける');
  assert.deepEqual(w5.runs, [[{ tapText: 'いいよ' }]], 'AA5: いいよをタップ');
  assert.deepEqual(w5.taps, [], 'AA5: 選択肢は直接押さない');
  console.log('ok AA: 約束の提案判断 (Produce 側)');
}

// AB. 約束の履行週はオーディション分岐をしない (約束の施設を履行する)
{
  const buildSnap = (withPromise) => {
    const snap = loadFixture('produce-schedule.json');
    snap.images.push({
      file: 'produce_top_trend_da_vo_vi.png',
      path: '(render-hook root)/0/0/0/0/0/2/4/2',
      center: { x: 1006, y: 515 }, bounds: { x: 0, y: 0, width: 0, height: 0 },
    });
    snap.texts.find((t) => t.text === 'シーズン 1').text = 'シーズン 2';
    snap.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/5/2').text = '300'; // メンタル (条件クリア)
    snap.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/6/1').text = '60'; // SP
    if (withPromise) {
      snap.images.push({
        file: 'promise_icon_s.png',
        path: '(render-hook root)/0/0/0/0/0/2/3/1/0/2',
        center: { x: 409, y: 413 }, bounds: { x: 390, y: 394, width: 38, height: 38 },
      });
    }
    return snap;
  };
  // 対照: 約束が無ければオーディションタブへ行く
  const w0 = makeWorld();
  w0.auto.start();
  w0.currentSnap = buildSnap(false);
  await w0.tick(1);
  assert.ok(w0.taps.some((t) => t && t.x === 114 && t.y === 420), 'AB対照: 約束なしならオデタブへ');
  // 約束あり → オデ分岐せず、約束のダンスレッスンを履行する
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = buildSnap(true);
  await w.tick(1);
  assert.ok(!w.taps.some((t) => t && t.x === 114 && t.y === 420), 'AB: 約束時はオデタブへ行かない');
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps, [dance.center, 'decisionButton'], 'AB: 約束の施設を実行');
  console.log('ok AB: 約束時はオーディション分岐なし');
}

// AC. 休み約束: ホームで約束対象が btnRest なら休んで履行する
{
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-home-promise-rest.json');
  await w.tick(1);
  assert.deepEqual(w.taps, ['btnRest'], 'AC: 休み約束では btnRest を押す');
  console.log('ok AC: 休み約束で休む');
}

// AD. 約束週はトラブル率 > 8 でも休まない (レッスン約束を優先)
{
  const w = makeWorld();
  w.auto.start();
  const snap = loadFixture('produce-schedule-promise.json'); // danceLesson 約束
  snap.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/5/1').text = '15'; // トラブル率 15%
  w.currentSnap = snap;
  await w.tick(1);
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps[0], dance.center, 'AD: 約束のレッスンを選ぶ (戻らない)');
  assert.equal(w.taps[1], 'decisionButton', 'AD: 決定ボタン');
  assert.equal(w.auto.produce.restPending, false, 'AD: restPending は立たない');
  console.log('ok AD: 約束週はトラブル率が高くても休まない');
}

// AD2. 対照: 約束が無ければトラブル率 > 8 で戻って休む
{
  const w = makeWorld();
  w.auto.start();
  const snap = loadFixture('produce-schedule-promise.json');
  snap.images = snap.images.filter((im) => !String(im.file || '').includes('promise_icon_s'));
  snap.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/5/1').text = '15'; // トラブル率 15%
  w.currentSnap = snap;
  await w.tick(1);
  assert.equal(w.auto.produce.restPending, true, 'AD2: restPending が立つ');
  assert.equal(w.taps.length, 1, 'AD2: 戻るボタンだけを押す');
  console.log('ok AD2: 約束なしでは休む');
}

// AE. レッスン約束の週は restPending が立っていてもホームで休まない
{
  const w = makeWorld();
  w.auto.start();
  w.auto.produce.restPending = true;
  w.currentSnap = loadFixture('produce-home-promise-lesson.json'); // produceButton 約束
  await w.tick(1);
  assert.deepEqual(w.taps, ['produceButton'], 'AE: 休まずプロデュース開始');
  assert.equal(w.auto.produce.restPending, false, 'AE: restPending は落とされる');
  console.log('ok AE: レッスン約束が restPending に優先');
}

// AF1. status の鮮度: 古い audition snap の status で新しい schedule snap を
//      上書きしない (メンタルが目標を超えてもラジオを選び続けたバグ)
{
  const w = makeWorld();
  w.auto.start();
  w.auto.produce.snaps.audition = loadFixture('produce-audition.json'); // status は初期値 (me 50)
  const sched = loadFixture('produce-schedule.json');
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/3/2').text = '200'; // 特化 200 (modeTarget 到達)
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/5/2').text = '200'; // メンタル 200 (mentalTarget 到達)
  for (const im of sched.images) {
    if (/icon_circle\/\d+\.png$/.test(im.file || '')) im.center = { x: -5000, y: -5000 }; // サポートなし
  }
  w.currentSnap = sched;
  await w.tick(1);
  assert.equal(w.status().produceState.status.me, 200, 'AF1: status は schedule の最新値');
  const talk = w.status().produceState.facilities.find((f) => f.name === 'talkWork');
  assert.deepEqual(w.taps[0], talk.center, 'AF1: 全目標到達なら SP (トーク)');
  console.log('ok AF1: status は schedule の最新値を使う');
}

// AF2. 必要度がサポート配置数より優先される: 全目標到達なら必要度順の
//      先頭 (SP = トーク) が、サポート 0 でもサポート 2 の dance に勝つ
{
  const w = makeWorld();
  w.auto.start();
  const sched = loadFixture('produce-schedule.json');
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/3/2').text = '200'; // 特化到達
  sched.texts.find((t) => t.path === '(render-hook root)/0/0/0/0/0/2/4/5/2').text = '200'; // メンタル到達
  // 配置は dance 2 / radio 2 / talk 0 だが、必要度順 [talk, dance, radio]
  // の先頭である talk が勝つ
  w.currentSnap = sched;
  await w.tick(1);
  const talk = w.status().produceState.facilities.find((f) => f.name === 'talkWork');
  assert.deepEqual(w.taps[0], talk.center, 'AF2: 必要度 (SP) がサポート数より優先');
  console.log('ok AF2: 必要度がサポート数より優先');
}

// AG. True End 計画週は条件なしでオーディションへ (S1・流行なし・メンタル不足でも)
{
  const w = makeWorld();
  w.auto.config.trueEnd = true;
  w.auto.config.auditionPlan = [{ season: 1, week: 1 }];
  w.auto.start();
  w.currentSnap = loadFixture('produce-schedule.json'); // S1 第1週
  await w.tick(1);
  assert.deepEqual(w.taps, [{ x: 114, y: 420 }], 'AG: 計画週はオーディションタブへ');
  console.log('ok AG: 計画週は無条件でオデへ');
}

// AG2. 対照: trueEnd でなければ計画は効かない (S1 は従来どおり行かない)
{
  const w = makeWorld();
  w.auto.config.auditionPlan = [{ season: 1, week: 1 }];
  w.auto.start();
  w.currentSnap = loadFixture('produce-schedule.json');
  await w.tick(1);
  assert.ok(!w.taps.some((t) => t && t.x === 114 && t.y === 420), 'AG2: trueEnd でなければタブへ行かない');
  console.log('ok AG2: 計画は trueEnd 時のみ有効');
}

// AH. True End 計画と履行週が被る約束は断る (トラブル率 0 でも)
{
  const choiceBtn = (text, x) => ({
    name: null, id: 'path:x', texture: 'images/event/select_frame/frame.png',
    labels: [text], center: { x, y: 300 }, path: '(render-hook root)/0/0/0/0/6/1/' + x,
  });
  const commuSnap = (texts) => ({
    buttons: [choiceBtn('いいよ', 400), choiceBtn('やめておく', 700)],
    images: [], texts,
  });
  const dialogue = [{ text: '二週間後にお仕事の約束をしよう' }]; // ゲーム内は漢数字表記
  // 漢数字の変換範囲は 1〜5 のみ
  const probeP = makeWorld().auto.produce;
  assert.equal(probeP.promiseWeeksAhead({ texts: [{ text: '一週間後' }] }), 1, 'AH: 一週間後 = 1');
  assert.equal(probeP.promiseWeeksAhead({ texts: [{ text: '五週間後' }] }), 5, 'AH: 五週間後 = 5');
  assert.equal(probeP.promiseWeeksAhead({ texts: [{ text: '六週間後' }] }), null, 'AH: 六週間後は対象外');
  assert.equal(probeP.promiseWeeksAhead({ texts: [{ text: '来週' }] }), 1, 'AH: 来週 = 1');
  // 現在 S1 第1週 + 2週間後 = 第3週が計画週 → 断る
  const w1 = makeWorld();
  w1.auto.config.trueEnd = true;
  w1.auto.config.auditionPlan = [{ season: 1, week: 3 }];
  w1.auto.produce.state = { season: 1, weeksLeft: 8, troubleRate: 0 };
  assert.equal(await w1.auto.produce.promiseAction(commuSnap(dialogue)), true, 'AH1: 断る');
  assert.deepEqual(w1.taps, [{ x: 700, y: 300 }], 'AH1: 断る選択肢をタップ');
  assert.deepEqual(w1.runs, [], 'AH1: いいよは押さない');
  // 履行週が計画と被らなくても、お仕事 (特化でない) の提案は断る
  const w2 = makeWorld();
  w2.auto.config.trueEnd = true;
  w2.auto.config.auditionPlan = [{ season: 1, week: 4 }];
  w2.auto.produce.state = { season: 1, weeksLeft: 8, troubleRate: 0 };
  assert.equal(await w2.auto.produce.promiseAction(commuSnap(dialogue)), true, 'AH2: 特化でなければ断る');
  assert.deepEqual(w2.taps, [{ x: 700, y: 300 }], 'AH2: 断る選択肢をタップ');
  assert.deepEqual(w2.runs, [], 'AH2: いいよは押さない');
  // trueEnd でなくても、お仕事 (特化でない) の提案は断る
  const w3 = makeWorld();
  w3.auto.config.auditionPlan = [{ season: 1, week: 3 }];
  w3.auto.produce.state = { season: 1, weeksLeft: 8, troubleRate: 0 };
  assert.equal(await w3.auto.produce.promiseAction(commuSnap(dialogue)), true, 'AH3: 特化でなければ断る');
  assert.deepEqual(w3.taps, [{ x: 700, y: 300 }], 'AH3: 断る選択肢をタップ');
  assert.deepEqual(w3.runs, [], 'AH3: いいよは押さない');
  // 履行週が計画と被らず、特化 (ダンス) の提案なら受ける
  const w4 = makeWorld();
  w4.auto.config.trueEnd = true;
  w4.auto.config.auditionPlan = [{ season: 1, week: 4 }];
  w4.auto.produce.state = { season: 1, weeksLeft: 8, troubleRate: 0 };
  assert.equal(await w4.auto.produce.promiseAction(commuSnap([{ text: '二週間後にダンスレッスンの約束をしよう' }])), true, 'AH4: 特化なら受ける');
  assert.deepEqual(w4.runs, [[{ tapText: 'いいよ' }]], 'AH4: いいよをタップ');
  assert.deepEqual(w4.taps, [], 'AH4: 選択肢は直接押さない');
  console.log('ok AH: 計画と被る約束は断る');
}

// AI. 前シーズンのノルマに対して今の値が未達の項目は、約束の次に
//     優先する (今シーズンのノルマ未達やサポート配置数より優先)。
//     判定は今の status を前シーズンの目標と比べ、mode → mental の順。
//     SP は対象外
{
  // 今シーズン (S2) の値: da 50 / me 50。前シーズン (S1) の目標を
  // modeTarget[1]=40 (da は到達済み) / mentalTarget[1]=150 (me は未達)
  // とすると carry は radio。今シーズンの目標では da 50 < 250 で特化も
  // 未達だが、carry の radio が勝つ。radio のサポートは 0 に落として
  // あるので、サポート数でも dance が勝つ状況で検証する
  const w = makeWorld();
  w.auto.start();
  w.auto.config.modeTarget[1] = 40;
  w.auto.produce.lastSeason = 1;
  const snap = loadFixture('produce-schedule.json');
  for (const t of snap.texts) if (t.text === 'シーズン 1') t.text = 'シーズン 2';
  const radio = w.auto.produce.produceState(snap).facilities.find((f) => f.name === 'radioWork');
  snap.images = snap.images.filter((im) =>
    !(/^images\/content\/characters\/icon_circle\/\d+\.png$/.test(im.file || '') &&
      im.center && Math.abs(im.center.x - radio.center.x) <= 73 && im.center.y >= radio.center.y));
  w.currentSnap = snap;
  await w.tick(1);
  assert.deepEqual(w.taps[0], radio.center, 'AI1: 前シーズンのノルマ未達 (me) → ラジオ優先');
  assert.equal(w.taps[1], 'decisionButton', 'AI1: 決定ボタン');
  console.log('ok AI1: 前シーズンのノルマ未達は約束の次に優先');
}
{
  // 対照: 前シーズンの記録が無ければ従来どおり (サポート/必要度で dance)
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-schedule.json');
  await w.tick(1);
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps[0], dance.center, 'AI2: 前シーズン記録なし → 従来どおり dance');
  console.log('ok AI2: 前シーズン記録なしは従来動作');
}
{
  // 保持はシーズン替わりでのみ起きる (週替わりでは保持しない)
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-schedule.json'); // S1 / 残り8週
  await w.tick(1);
  assert.equal(w.auto.produce.lastSeason, null, 'AI3: 替わり前は null');
  const nextWeek = loadFixture('produce-schedule.json');
  for (const im of nextWeek.images) if (im.file === 'text_week_8.png') im.file = 'text_week_7.png';
  w.currentSnap = nextWeek; // S1 / 残り7週 (週替わりのみ)
  await w.tick(1);
  assert.equal(w.auto.produce.lastSeason, null, 'AI3: 週替わりでは保持しない');
  const nextSeason = loadFixture('produce-schedule.json');
  for (const t of nextSeason.texts) if (t.text === 'シーズン 1') t.text = 'シーズン 2';
  w.currentSnap = nextSeason; // S2 / 残り8週 (シーズン替わり)
  await w.tick(1);
  assert.equal(w.auto.produce.lastSeason, 1, 'AI3: 前シーズンの番号を保持');
  console.log('ok AI3: シーズン替わりで前シーズンを保持');
}
{
  // SP はこの処理の対象外: 前シーズンの目標に対して mode / mental が
  // 到達済みで SP だけ低い値でも、優先は付かない
  const w = makeWorld();
  w.auto.start();
  w.auto.config.spTarget = 30;
  w.auto.config.modeTarget[1] = 40;   // 今の da 50 は前シーズン目標に到達済み
  w.auto.config.mentalTarget[1] = 40; // 今の me 50 も到達済み (sp は 0 < 30)
  w.auto.produce.lastSeason = 1;
  const snap = loadFixture('produce-schedule.json');
  for (const t of snap.texts) if (t.text === 'シーズン 1') t.text = 'シーズン 2';
  w.currentSnap = snap;
  await w.tick(1);
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.deepEqual(w.taps[0], dance.center, 'AI4: SP は対象外 → 従来どおり dance');
  console.log('ok AI4: SP は前シーズンのノルマ比較の対象外');
}

{
  // 選択中の施設は詳細パネルの action_table_base_N から読める
  // (produce-schedule-selected.json は実ゲームで Vi を選択中のスナップ)
  const w = makeWorld();
  const sel = w.auto.produce.produceState(loadFixture('produce-schedule-selected.json'));
  assert.equal(sel.selectedFacility, 'visualLesson', 'AJ1: Vi 選択中 → visualLesson');
  const un = w.auto.produce.produceState(loadFixture('produce-schedule.json'));
  assert.equal(un.selectedFacility, 'vocalLesson', 'AJ1: 初期表示 → vocalLesson');
  console.log('ok AJ1: selectedFacility (詳細パネル base_N)');
}
{
  // 選択がズレたまま (タップが効かない) なら施設タップ 1 回のみ
  // (再試行なし)、決定ボタンは押さない
  const w = makeWorld();
  w.auto.start();
  w.noSelectTimes = 99;
  w.currentSnap = loadFixture('produce-schedule.json');
  await w.tick(1);
  for (let i = 0; i < 100 && w.taps.length < 1; i++) await flush(); // 処理の完了待ち
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.equal(w.taps.length, 1, 'AJ2: 施設タップ 1 回のみ (再試行なし)');
  assert.ok(w.taps.every((t) => t && t.x === dance.center.x && t.y === dance.center.y), 'AJ2: 全部 danceLesson のタップ');
  assert.ok(!w.taps.includes('decisionButton'), 'AJ2: 決定ボタンは押さない');
  console.log('ok AJ2: 選択不一致なら決定しない');
}
{
  // 1 回目のタップで一致したら、決定まで進む
  const w = makeWorld();
  w.auto.start();
  w.currentSnap = loadFixture('produce-schedule.json');
  await w.tick(1);
  for (let i = 0; i < 100 && w.taps.length < 2; i++) await flush(); // 処理の完了待ち
  const dance = w.status().produceState.facilities.find((f) => f.name === 'danceLesson');
  assert.equal(w.taps.length, 2, 'AJ3: 施設タップ + 決定');
  assert.deepEqual(w.taps[0], dance.center, 'AJ3: 施設タップ');
  assert.equal(w.taps[1], 'decisionButton', 'AJ3: 一致後に決定');
  console.log('ok AJ3: 一致したら決定まで進む');
}

// AK. バトル中は wing の tick が battleUtil.mode に config.mode を代入する
{
  const w = makeWorld();
  w.auto.config.mode = 3; // visual 特化
  w.active.add('ctx:battle');
  w.auto.start();
  await w.tick(1);
  assert.equal(w.battle.battleUtil.mode, 3, 'AK: mode が wing の config.mode で上書きされる');
  console.log('ok AK: バトル中の mode 代入 (sc-wing tick)');
}

// AL. 約束の提案 (produce-talk-promise2) は wing の tick が判断する
{
  const choiceBtn = (text, x) => ({
    name: null, id: 'path:x', texture: 'images/event/select_frame/frame.png',
    labels: [text], center: { x, y: 300 }, path: '(render-hook root)/0/0/0/0/6/1/' + x,
  });
  const w = makeWorld();
  w.active.add('ctx:produce-talk');
  w.active.add('ctx:produce-talk-promise2');
  w.auto.produce.state = { troubleRate: 3 };
  w.currentSnap = { buttons: [choiceBtn('いいよ', 400), choiceBtn('やめておく', 700)], images: [], texts: [] };
  w.auto.start();
  await w.tick(1);
  assert.deepEqual(w.taps, [{ x: 700, y: 300 }], 'AL: トラブル率 > 0 なので断る選択肢をタップ');
  console.log('ok AL: 約束の提案判断 (sc-wing tick)');
}

// AN. HLUI: 最初に state / log の 2 セクション。state は publish で差し替え、log は blog が積む
{
  const w = makeWorld();
  w.auto.start();
  const tab = w.hluiTabs['sc-wing'];
  assert.ok(tab, 'AN: HLUI タブが作られる');
  const state = tab.content.find((n) => n.id === 'state');
  const log = tab.content.find((n) => n.id === 'log');
  assert.ok(state && Array.isArray(state.section), 'AN: state セクションがある');
  assert.ok(log && Array.isArray(log.section), 'AN: log セクションがある');
  assert.ok(state.section.some((n) => n.text === 'sc-wing'), 'AN: state に状態行が入る');
  const before = log.section.length;
  w.auto.start(); // 既に実行中です の blog
  assert.ok(log.section.length > before, 'AN: blog が log に積まれる');
  assert.ok(log.section[log.section.length - 1].text.includes('既に実行中'), 'AN: 積まれたのは blog の行');
  const logLen = log.section.length;
  await w.tick(5); // hluiPublish で state だけが差し替わる
  assert.equal(tab.content.find((n) => n.id === 'log').section.length, logLen, 'AN: publish 後も log は残る');
  console.log('ok AN: HLUI state / log セクション (sc-wing)');
}

console.log('PRODUCE-AUTO TESTS PASSED');
