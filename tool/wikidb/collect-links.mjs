// wikiwiki.jp/shinycolors リンク収集
//   1. トップページの「283プロ所属アイドル」セクションからアイドルページへのリンクを収集
//   2. 各アイドルページの「プロデュースアイドル」セクションからカードページへのリンクを収集
//   3. 結果を links.json に保存
// 使い方: node collect-links.mjs
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const BASE = 'https://wikiwiki.jp/shinycolors/';
const OUT = new URL('./links.json', import.meta.url);
const FETCH_DELAY_MS = 800;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 wikidb-collect-links';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchDoc(url) {
  // 429 / 503 は間隔を空けてリトライ (Retry-After があれば従う)
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.ok) {
      const html = await res.text();
      return new JSDOM(html, { url }).window.document;
    }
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

// 見出し (完全一致を優先、なければ部分一致) から次の同レベル以上の見出しまでの <a> を文書順に返す
function sectionLinks(doc, headingText) {
  const headings = [...doc.querySelectorAll('h1,h2,h3,h4')];
  const h = headings.find((e) => e.textContent.trim() === headingText)
        || headings.find((e) => e.textContent.trim().includes(headingText));
  if (!h) return [];
  const level = Number(h.tagName[1]);
  const links = [];
  let inSection = false;
  for (const n of doc.querySelectorAll('h1,h2,h3,h4,a')) {
    if (n === h) { inSection = true; continue; }
    if (!inSection) continue;
    if (/^H[1-4]$/.test(n.tagName) && Number(n.tagName[1]) <= level) break;
    if (n.tagName === 'A') links.push(n);
  }
  return links;
}

// wiki ページへのリンクなら { pageName(デコード済み), url(絶対) }、それ以外は null
function pageLink(a) {
  const href = a.getAttribute('href');
  if (!href) return null;
  const u = new URL(href, BASE);
  if (u.origin !== 'https://wikiwiki.jp') return null;
  if (!u.pathname.startsWith('/shinycolors/')) return null;
  if (u.pathname.includes('::cmd')) return null; // 編集等のコマンドリンクを除外
  const pageName = decodeURIComponent(u.pathname.slice('/shinycolors/'.length));
  if (!pageName) return null;
  u.hash = '';
  return { pageName, url: u.toString() };
}

// ---- 1. トップページからアイドル一覧を収集 ----
console.log('トップページを取得:', BASE);
const topDoc = await fetchDoc(BASE);
const idols = [];
{
  const seen = new Set();
  for (const a of sectionLinks(topDoc, '283プロ所属アイドル')) {
    const link = pageLink(a);
    if (!link) continue;
    if (a.getAttribute('href').includes('#')) continue; // ユニット紹介へのアンカーリンクを除外
    // アイドルページは「リンク文字列 = ページ名」。ユニット紹介などの一般ページは除外
    if (link.pageName !== a.textContent.trim()) continue;
    if (link.pageName === 'アイドルユニット紹介' || link.pageName === 'アイドル呼称一覧') continue;
    if (seen.has(link.url)) continue;
    seen.add(link.url);
    idols.push({ name: link.pageName, url: link.url, produce: [] });
  }
}
console.log(`アイドル ${idols.length} 件`);

// ---- 2. 各アイドルページからプロデュースアイドルのリンクを収集 ----
for (const idol of idols) {
  try {
    const doc = await fetchDoc(idol.url);
    const seen = new Set();
    for (const a of sectionLinks(doc, 'プロデュースアイドル')) {
      const link = pageLink(a);
      if (!link || seen.has(link.url)) continue; // テキストリンクと画像リンクが重複するので URL で一意化
      seen.add(link.url);
      idol.produce.push({ title: link.pageName, url: link.url });
    }
    console.log(`${idol.name}: プロデュース ${idol.produce.length} 件`);
  } catch (e) {
    idol.error = String(e.message || e);
    console.log(`${idol.name}: 取得失敗 (${idol.error})`);
  }
  await sleep(FETCH_DELAY_MS);
}

// ---- 3. JSON に保存 ----
const out = { source: BASE, fetchedAt: new Date().toISOString(), idols };
fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
const total = idols.reduce((s, i) => s + i.produce.length, 0);
console.log(`保存完了: ${OUT.pathname} (アイドル ${idols.length} 件 / プロデュースリンク合計 ${total} 件)`);
