import { chromium } from 'playwright';
import fs from 'node:fs';

const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const url = 'https://shinycolors.enza.fun/';

const ctx = await chromium.launchPersistentContext('/home/hatch/workspace/browser-test/profile', {
  executablePath: '/home/hatch/workspace/browser-test/chrome/chrome',
  args: ['--no-sandbox'],
});

const before = (await ctx.cookies()).filter(c => c.domain.includes('enza.fun'));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupPath = `/home/hatch/workspace/browser-test/cookies-backup-${stamp}.json`;
fs.writeFileSync(backupPath, JSON.stringify(before, null, 1), { mode: 0o600 });
console.log('backup:', backupPath, 'cookies:', before.map(c => c.name).join(','));

await ctx.addCookies(input.cookies.map(c => ({
  name: c.name,
  value: c.value,
  url,
  httpOnly: !!c.httpOnly,
  secure: true,
})));

const after = await ctx.cookies(url);
for (const c of input.cookies) {
  const found = after.find(x => x.name === c.name);
  console.log(found ? `set ok: ${c.name} (len ${found.value.length}, httpOnly=${found.httpOnly}, domain=${found.domain})` : `MISSING: ${c.name}`);
}
await ctx.close();
