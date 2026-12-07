import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { transform } from 'esbuild';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const CRITICAL = ['tokens.css', 'fonts.css', 'app.css'];

/**
 * Puts the styles needed for the first paint straight into index.html, so text can appear in the right font and
 * colours without waiting for a stylesheet request.
 */
function inlineCriticalCss(): Plugin {
  return {
    name: 'alva-inline-critical-css',
    async transformIndexHtml(html) {
      const css = CRITICAL.map((name) => readFileSync(resolve(import.meta.dirname, 'src/styles', name), 'utf8')).join('\n');
      const { code } = await transform(css, { loader: 'css', minify: true });
      return html.replace('<!--critical-css-->', `<style>${code.trim()}</style>`);
    },
  };
}

export default defineConfig({
  plugins: [inlineCriticalCss()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: 'safari16' },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
  },
});
