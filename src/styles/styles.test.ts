import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const fonts = readFileSync(resolve(root, 'src/styles/fonts.css'), 'utf8');
const tokens = readFileSync(resolve(root, 'src/styles/tokens.css'), 'utf8');

describe('fonts.css', () => {
  const faces = fonts.match(/@font-face\s*{[^}]*}/g) ?? [];

  it('declares the eight Folio faces, without Geist', () => {
    expect(faces).toHaveLength(8);
    expect(fonts).not.toMatch(/geist/i);
  });

  it('blocks rather than swaps, so text never changes font after it appears', () => {
    for (const face of faces) expect(face).toMatch(/font-display:\s*block/);
  });

  it('points only at files that are shipped', () => {
    const urls = [...fonts.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1] ?? '');
    expect(urls).toHaveLength(8);
    for (const url of urls) {
      expect(url.startsWith('/fonts/')).toBe(true);
      expect(existsSync(resolve(root, 'public', url.slice(1)))).toBe(true);
    }
  });
});

describe('tokens.css', () => {
  it('carries the Folio page colour in both themes', () => {
    expect(tokens).toContain('--eg-bg: #f6f1e7');
    expect(tokens).toContain('--eg-bg: #1c1915');
  });
});
