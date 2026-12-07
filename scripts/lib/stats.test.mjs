import { describe, expect, it } from 'vitest';
import { median, p95, verdict } from './stats.mjs';

describe('median', () => {
  it('is the middle value, or the mean of the two middle values', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it('is NaN for no samples', () => {
    expect(median([])).toBeNaN();
  });
});

describe('p95', () => {
  it('uses the nearest rank', () => {
    expect(p95(Array.from({ length: 20 }, (_, i) => 20 - i))).toBe(19);
    expect(p95([7])).toBe(7);
    expect(p95(Array.from({ length: 200 }, (_, i) => i + 1))).toBe(190);
  });

  it('is NaN for no samples', () => {
    expect(p95([])).toBeNaN();
  });
});

describe('verdict', () => {
  const open = { target: 400, limit: 700 };

  it('passes within target and limit', () => {
    expect(verdict({ median: 390, p95: 650 }, open)).toBe('PASS');
  });

  it('flags a median over target that is still within the limit', () => {
    expect(verdict({ median: 450, p95: 650 }, open)).toBe('OVER TARGET');
  });

  it('fails when the p95 exceeds the limit', () => {
    expect(verdict({ median: 390, p95: 701 }, open)).toBe('FAIL');
  });

  it('can hold the p95 itself to the target', () => {
    expect(verdict({ median: 5, p95: 20 }, { target: 16, limit: 33 }, true)).toBe('OVER TARGET');
    expect(verdict({ median: 5, p95: 15 }, { target: 16, limit: 33 }, true)).toBe('PASS');
  });

  it('fails when there is nothing to judge', () => {
    expect(verdict({ median: NaN, p95: NaN }, open)).toBe('FAIL');
  });
});
