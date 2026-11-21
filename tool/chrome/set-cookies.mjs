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

await ctx.addCookies(input.cookies.map(c => ({
  name: c.name,
  value: c.value,
  httpOnly: !!c.httpOnly,
  domain: ".enza.fun",
  path: "/",
  secure: true,
})));

const after = await ctx.cookies(url);
for (const c of input.cookies) {
  const found = after.find(x => x.name === c.name);
  console.log(found ? `set ok: ${c.name} (len ${found.value.length}, httpOnly=${found.httpOnly}, domain=${found.domain})` : `MISSING: ${c.name}`);
}
await ctx.close();
