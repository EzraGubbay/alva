import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { transform } from 'esbuild';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const CRITICAL = ['tokens.css', 'fonts.css', 'term.css', 'app.css', 'reading.css', 'edit.css', 'print.css'];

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
  resolve: {
    alias: {
      // The browser build of this package decodes entities with a DOM element, and the renderer runs in a worker,
      // where there is no DOM. Its plain build does the same job from a table.
      'decode-named-character-reference': resolve(
        import.meta.dirname,
        'node_modules/decode-named-character-reference/index.js',
      ),
    },
  },
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: 'safari16' },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
  },
});
