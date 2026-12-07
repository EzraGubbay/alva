import { describe, expect, it } from 'vitest';
import { retry } from './retry.mjs';

describe('retry', () => {
  it('returns the first success, with the failures that came before it', async () => {
    let calls = 0;
    const { value, failures } = await retry(3, async () => {
      calls++;
      if (calls < 3) throw new Error(`attempt ${calls} failed`);
      return 'painted';
    });
    expect(value).toBe('painted');
    expect(failures).toEqual(['attempt 1 failed', 'attempt 2 failed']);
    expect(calls).toBe(3);
  });

  it('reports no failures when the first attempt succeeds', async () => {
    expect(await retry(3, async () => 1)).toEqual({ value: 1, failures: [] });
  });

  it('gives up after the allowed attempts, naming every failure', async () => {
    let calls = 0;
    const attempt = async () => {
      calls++;
      throw new Error(`attempt ${calls} failed`);
    };
    await expect(retry(2, attempt)).rejects.toThrow('attempt 1 failed; attempt 2 failed');
    expect(calls).toBe(2);
  });
});
