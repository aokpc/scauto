import { chromium } from 'playwright';
import fs from 'node:fs';
import { PROFILE_DIR, CHROME_BIN, cookieBackupPath } from './paths.mjs';

const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const url = 'https://shinycolors.enza.fun/';

const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
  executablePath: CHROME_BIN,
  args: ['--no-sandbox'],
});

const before = (await ctx.cookies()).filter(c => c.domain.includes('enza.fun'));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupPath = cookieBackupPath(stamp);
fs.writeFileSync(backupPath, JSON.stringify(before, null, 1), { mode: 0o600 });
console.log('backup:', backupPath, 'cookies:', before.map(c => c.name).join(','));

// domain を明示する。url 指定だと host-only cookie になり、ゲームの認証を
// 決める .enza.fun の _enza_session を上書きできない (2026-11-19 の実績)。
// 入力に domain があれば尊重し、無ければ名前で既定値を選ぶ。
const domainFor = (c) => c.domain
  || (c.name === '_enza_session' ? '.enza.fun' : '.shinycolors.enza.fun');
// 既存の同名 cookie (host-only の重複含む) を消してから入れ直す
for (const c of input.cookies) {
  try { await ctx.clearCookies({ name: c.name }); } catch (e) { /* フィルタ未対応なら続行 */ }
}
// expires が無いとセッション cookie になり、プロセス終了時に破棄されて
// 次回起動で消える (2026-11-21 Mac で実証: 2回目の backup に残らない。
// expires を持つ OptanonConsent は保持された)。入力にあれば尊重し、
// 無ければ既定で 30 日先を付ける。
const defaultExpires = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
await ctx.addCookies(input.cookies.map(c => ({
  name: c.name,
  value: c.value,
  domain: domainFor(c),
  path: '/',
  expires: (c.expires && c.expires > 0) ? c.expires : defaultExpires,
  httpOnly: !!c.httpOnly,
  secure: true,
})));

const after = await ctx.cookies(url);
for (const c of input.cookies) {
  const found = after.find(x => x.name === c.name);
  console.log(found ? `set ok: ${c.name} (len ${found.value.length}, httpOnly=${found.httpOnly}, domain=${found.domain})` : `MISSING: ${c.name}`);
}
await ctx.close();
