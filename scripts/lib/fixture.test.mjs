import { describe, expect, it } from 'vitest';
import { makeMarkdown } from './fixture.mjs';

describe('makeMarkdown', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    expect(makeMarkdown(1, 50_000)).toBe(makeMarkdown(1, 50_000));
    expect(makeMarkdown(1, 50_000)).not.toBe(makeMarkdown(2, 50_000));
  });

  it('is at least the requested size and not much more', () => {
    for (const target of [50_000, 1_048_576]) {
      const bytes = Buffer.byteLength(makeMarkdown(3, target));
      expect(bytes).toBeGreaterThanOrEqual(target);
      expect(bytes).toBeLessThanOrEqual(target + 4096);
    }
  });

  it('mixes the elements a real document has', () => {
    const text = makeMarkdown(1, 50_000);
    expect(text).toMatch(/^# /m);
    expect(text).toMatch(/^## /m);
    expect(text).toMatch(/^- /m);
    expect(text).toContain('$$');
    expect(text).toMatch(/\$[^$\n]+\$/);
    expect(text).toContain('```');
    expect(text).toContain('|---');
    expect(text).toMatch(/[֐-׿]/);
  });
});
