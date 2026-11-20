// wikiwiki.jp/shinycolors プロデュースカードページから選択肢情報を収集
//   対象セクション: アイドルイベント / プロデュースイベント / Morningイベント / オーディション前
//   各イベント表 (.h-scrollable) を形式で判定して 3 タイプに分類する:
//     vovida3 : ヘッダ [選択肢|Vo|Da|Vi|メンタル|SP]、効果はステータス増減
//     perfect3: 行ラベル [パーフェクト|グッド|ノーマル]、効果は判定 (Morning)
//     tension3: 行ラベル [テンションアップ|変化なし|テンションダウン]、効果はテンション (オーディション前)
// 使い方:
//   node collect-events.mjs              … links.json の全カードを処理し events.json に保存
//   node collect-events.mjs <pageUrl>    … 1 ページだけ処理して標準出力に表示 (動作確認用)
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 wikidb-collect-events';
const FETCH_DELAY_MS = 800;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchDoc(url) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { 'User-Agent': UA } });
    } catch (e) {
      if (attempt >= 4) throw e;
      console.log(`  fetch 失敗 → リトライ (${attempt + 1}/4)`);
      await sleep([2000, 5000, 10000, 20000][attempt]);
      continue;
    }
    if (res.ok) return new JSDOM(await res.text(), { url }).window.document;
    if ((res.status === 429 || res.status === 503) && attempt < 4) {
      const retryAfter = Number(res.headers.get('retry-after')) * 1000;
      const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : [2000, 5000, 10000, 20000][attempt];
      console.log(`  HTTP ${res.status} → ${wait}ms 待ってリトライ (${attempt + 1}/4)`);
      await sleep(wait);
      continue;
    }
    throw new Error(`HTTP ${res.status}: ${url}`);
  }
}

const CATEGORIES = new Map([
  ['アイドルイベント', 'idol'],
  ['プロデュースイベント', 'produce'],
  ['Morningイベント', 'morning'],
  ['オーディション前', 'audition'],
]);

const cellText = (c) => c.textContent.replace(/\s+/g, ' ').trim();
// wiki の表記揺れ: 全角の符号・数字 (＋20 / －5 / ２０) が混ざるページがある。
// そのまま parseInt すると NaN → 0 になり、効果を取りこぼす (西城樹里
// 「スニーカーそんぐ」Vo ＋20 が 0 になった実例)。半角へ寄せてから読む。
const num = (s) => {
  if (s == null) return 0;
  const t = String(s)
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/＋/g, '+')
    .replace(/[－−]/g, '-');
  const n = parseInt(t, 10);
  return Number.isFinite(n) ? n : 0;
};

// 1 つのイベント表をパースする。選択肢表でなければ null
function parseEventTable(table, name) {
  const rows = [...table.querySelectorAll('tr')].map((r) => [...r.querySelectorAll('th,td')].map(cellText));
  let intro = null, before = null;
  for (const r of rows) {
    if (r[0] === '冒頭') intro = r[1] ?? null;
    if (r[0] === '選択肢前') before = r[1] ?? null;
  }
  // vovida3: [選択肢|Vo|Da|Vi|メンタル|SP] ヘッダ
  const hi = rows.findIndex((r) => r[0] === '選択肢' && r[1] === 'Vo' && r[2] === 'Da' && r[3] === 'Vi');
  if (hi >= 0) {
    const body = rows.slice(hi + 1).filter((r) => r.length >= 2);
    const eff = (r) => ({ vo: num(r[1]), da: num(r[2]), vi: num(r[3]), mental: num(r[4]), sp: num(r[5]) });
    if (body.length === 1 && (body[0][0] === 'なし' || body[0][0] === '選択肢なし')) {
      return { name, type: 'vovida3', intro, before: null, choices: [], effect: eff(body[0]) };
    }
    return {
      name, type: 'vovida3', intro, before,
      choices: body.map((r) => ({ text: r[0], effect: eff(r) })),
    };
  }
  // perfect3 / tension3: 行ラベルが効果
  const JUDGE = { 'パーフェクト': 'perfect', 'グッド': 'good', 'ノーマル': 'normal' };
  const TENSION = { 'テンションアップ': '+', '変化なし': '0', 'テンションダウン': '-' };
  const judgeRows = rows.filter((r) => r[0] in JUDGE);
  if (judgeRows.length) {
    return {
      name, type: 'perfect3', intro, before,
      choices: judgeRows.map((r) => ({ text: r[1], effect: r[0] })),
    };
  }
  const tensionRows = rows.filter((r) => r[0] in TENSION);
  if (tensionRows.length) {
    return {
      name, type: 'tension3', intro, before,
      choices: tensionRows.map((r) => ({ text: r[1], effect: TENSION[r[0]] })),
    };
  }
  return null;
}

// ページ内の対象セクションにあるイベント表を集める
function collectEvents(doc) {
  const events = { idol: [], produce: [], morning: [], audition: [] };
  let category = null; // 現在の対象セクション
  let h4 = null;       // 現在のイベント名見出し
  for (const n of doc.querySelectorAll('h2,h3,h4,.h-scrollable')) {
    if (n.tagName === 'H3') {
      category = CATEGORIES.get(n.textContent.trim()) ?? null;
      h4 = null;
      continue;
    }
    if (n.tagName === 'H2') {
      // シナリオ編の見出しはセクションをまたぐので維持、それ以外はリセット
      if (!/編$/.test(n.textContent.trim())) { category = null; h4 = null; }
      continue;
    }
    if (n.tagName === 'H4') { h4 = n.textContent.trim(); continue; }
    if (!category) continue;
    // 表の先頭行が単独セルのラベル (Morning① など) ならそれをイベント名にする
    const firstRow = n.querySelector('tr');
    const label = firstRow && firstRow.children.length === 1 ? cellText(firstRow.children[0]) : null;
    const ev = parseEventTable(n, label || h4);
    if (ev && ev.choices.length > 0) events[category].push(ev); // 選択肢なしイベントは除外
  }
  return events;
}

// ---- 実行 ----
const single = process.argv[2];
if (single) {
  const doc = await fetchDoc(single);
  console.log(JSON.stringify(collectEvents(doc), null, 1));
} else {
  const links = JSON.parse(fs.readFileSync(new URL('./links.json', import.meta.url), 'utf8'));
  const outPath = new URL('./events.json', import.meta.url);
  // 再開対応: 既存の events.json があれば成功済みカードを引き継ぎ、途中から再開する
  const byUrl = new Map();
  if (fs.existsSync(outPath)) {
    try {
      for (const c of JSON.parse(fs.readFileSync(outPath, 'utf8')).cards || []) {
        if (!c.error) byUrl.set(c.url, c);
      }
    } catch { /* 壊れていたら最初から */ }
  }
  const flat = links.idols.flatMap((idol) => idol.produce.map((card) => ({ idol: idol.name, card })));
  const save = () => {
    const cards = flat.map(({ card }) => byUrl.get(card.url)).filter(Boolean);
    const out = { source: links.source, fetchedAt: new Date().toISOString(), cards };
    fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n');
    return cards;
  };
  let done = 0;
  for (const { idol, card } of flat) {
    done++;
    if (byUrl.has(card.url)) { console.log(`[${done}/${flat.length}] ${card.title}: 収集済み (スキップ)`); continue; }
    try {
      const doc = await fetchDoc(card.url);
      const events = collectEvents(doc);
      byUrl.set(card.url, { idol, title: card.title, url: card.url, events });
      console.log(`[${done}/${flat.length}] ${card.title}: idol ${events.idol.length} / produce ${events.produce.length} / morning ${events.morning.length} / audition ${events.audition.length}`);
    } catch (e) {
      byUrl.set(card.url, { idol, title: card.title, url: card.url, error: String(e.message || e) });
      console.log(`[${done}/${flat.length}] ${card.title}: 取得失敗 (${e.message || e})`);
    }
    save(); // 1 カードごとに保存し、中断されても済んだ分は残す
    await sleep(FETCH_DELAY_MS);
  }
  const cards = save();
  const eventsTotal = cards.reduce((s, c) => s + (c.events ? c.events.idol.length + c.events.produce.length + c.events.morning.length + c.events.audition.length : 0), 0);
  console.log(`保存完了: events.json (カード ${cards.length} 件 / イベント合計 ${eventsTotal} 件)`);
}
