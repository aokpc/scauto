import { chromium } from 'playwright';

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--use-gl=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1136, height: 640 } });

// 1) ページ読み込み
await page.setContent(`<!doctype html><title>smoke</title><canvas id="c" width="1136" height="640"></canvas>`);

// 2) ユーザースクリプト相当の注入 (document-start 相当の評価 + addScriptTag)
await page.addScriptTag({ content: `window.__injected = { at: Date.now(), ua: navigator.userAgent };` });
const injected = await page.evaluate(() => window.__injected);
console.log('injected:', JSON.stringify(injected));

// 3) WebGL コンテキストが取れるか (Pixi 前提)
const webgl = await page.evaluate(() => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
  if (!gl) return null;
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    version: gl.getParameter(gl.VERSION),
    renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
  };
});
console.log('webgl:', JSON.stringify(webgl));

// 4) スクリーンショットが撮れるか
await page.screenshot({ path: 'smoke.png' });
console.log('screenshot: ok');

await browser.close();
