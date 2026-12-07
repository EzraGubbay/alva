// Copies the parts of MathJax the app loads at run time into public/mathjax, so math works offline: the combined
// component, the safe extension, the TeX extensions that are loaded on demand, and the fonts.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const from = resolve(ROOT, 'node_modules/mathjax/es5');
const to = resolve(ROOT, 'public/mathjax');
const PARTS = ['tex-mml-chtml.js', 'ui/safe.js', 'input/tex/extensions', 'output/chtml/fonts/woff-v2'];

if (!existsSync(from)) {
  console.error('mathjax is not installed; run pnpm install');
  process.exit(1);
}
rmSync(to, { recursive: true, force: true });
for (const part of PARTS) {
  mkdirSync(dirname(resolve(to, part)), { recursive: true });
  cpSync(resolve(from, part), resolve(to, part), { recursive: true });
}
