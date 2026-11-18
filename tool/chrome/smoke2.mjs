import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/home/hatch/workspace/browser-test/chrome/chrome', args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await browser.newPage();
await page.setContent('<canvas id="c"></canvas>');
const gl = await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl'); return g ? g.getParameter(g.VERSION) : null; });
console.log('copied chrome webgl:', gl);
await browser.close();
