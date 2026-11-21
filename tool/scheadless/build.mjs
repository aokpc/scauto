// web/ の Preact TSX を static/ にビルドする。
//   node build.mjs           一回ビルド
//   node build.mjs --watch   監視ビルド (index.html / style.css は起動時にコピー)
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(HERE, 'web');
const STATIC = path.join(HERE, 'static');
fs.mkdirSync(STATIC, { recursive: true });
fs.copyFileSync(path.join(WEB, 'index.html'), path.join(STATIC, 'index.html'));
fs.copyFileSync(path.join(WEB, 'style.css'), path.join(STATIC, 'style.css'));

const options = {
  entryPoints: [path.join(WEB, 'app.tsx')],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2020',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  outfile: path.join(STATIC, 'app.js'),
};

if (process.argv.includes('--watch')) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log('watching web/ ...');
} else {
  await esbuild.build(options);
  console.log('built static/');
}
