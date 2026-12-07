import { describe, expect, it } from 'vitest';
import { retry } from './retry.mjs';

describe('retry', () => {
  it('returns the first success and stops trying', async () => {
    let calls = 0;
    const result = await retry(3, async () => {
      calls++;
      if (calls < 3) throw new Error(`attempt ${calls} failed`);
      return 'painted';
    });
    expect(result).toBe('painted');
    expect(calls).toBe(3);
  });

  it('gives up after the allowed attempts with the last error', async () => {
    let calls = 0;
    const attempt = async () => {
      calls++;
      throw new Error(`attempt ${calls} failed`);
    };
    await expect(retry(2, attempt)).rejects.toThrow('attempt 2 failed');
    expect(calls).toBe(2);
  });
});
