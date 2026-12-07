import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { countLines, waitForLine } from './log.mjs';

const scratch = () => join(mkdtempSync(join(tmpdir(), 'alva-log-test-')), 'log.jsonl');

describe('countLines', () => {
  it('is zero for a missing file', () => {
    expect(countLines(scratch())).toBe(0);
  });

  it('counts complete lines', () => {
    const file = scratch();
    writeFileSync(file, '{"a":1}\n{"a":2}\n');
    expect(countLines(file)).toBe(2);
  });
});

describe('waitForLine', () => {
  it('gives up with a clear message when no report arrives', async () => {
    await expect(waitForLine(scratch(), 0, 50)).rejects.toThrow(/no paint report within 50 ms/);
  });

  it('returns the first line written after the ones already there', async () => {
    const file = scratch();
    writeFileSync(file, '{"js":{"painted":0}}\n');
    setTimeout(() => appendFileSync(file, '{"js":{"painted":1}}\n'), 30);
    expect(await waitForLine(file, 1, 1000)).toEqual({ js: { painted: 1 } });
  });
});
