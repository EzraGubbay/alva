import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const config = JSON.parse(readFileSync(resolve(import.meta.dirname, '../src-tauri/tauri.conf.json'), 'utf8'));
const security = config.app.security;
const directive = (name: string): string =>
  (security.csp as string)
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `)) ?? '';

describe('content security policy', () => {
  it('lets the editor and the math engine add their own styles', () => {
    // Tauri adds a nonce to style-src when index.html has an inline <style>; a nonce makes the browser ignore
    // 'unsafe-inline', which silently drops every stylesheet a library inserts at run time.
    expect(directive('style-src')).toContain("'unsafe-inline'");
    expect(security.dangerousDisableAssetCspModification).toEqual(['style-src']);
  });

  it('never allows inline or remote scripts', () => {
    expect(directive('script-src')).toBe("script-src 'self'");
    expect(directive('default-src')).toBe("default-src 'self'");
  });
});

describe('bundle', () => {
  it('is ad-hoc signed, so a downloaded copy is not reported as damaged', () => {
    expect(config.bundle.macOS.signingIdentity).toBe('-');
  });
});
