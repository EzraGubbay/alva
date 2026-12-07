import { describe, expect, it } from 'vitest';
import { noticeText, type OpenPayload, readBoot, titleFor } from './boot';

const EMPTY: OpenPayload = { file: null, error: null, bench: null };

describe('readBoot', () => {
  it('gives an empty payload when nothing was injected', () => {
    expect(readBoot({})).toEqual(EMPTY);
  });

  it('gives an empty payload when the injected value is malformed', () => {
    expect(readBoot({ __ALVA_BOOT__: 'nope' })).toEqual(EMPTY);
    expect(readBoot({ __ALVA_BOOT__: { file: { path: 1 } } })).toEqual(EMPTY);
  });

  it('returns the injected payload', () => {
    const p: OpenPayload = { file: { path: '/a/b c.md', text: 'hi' }, error: null, bench: { scenario: 'open' } };
    expect(readBoot({ __ALVA_BOOT__: p })).toEqual(p);
  });
});

describe('titleFor', () => {
  it('is the file name', () => {
    expect(titleFor({ file: { path: '/a/b c.md', text: '' }, error: null, bench: null })).toBe('b c.md');
  });

  it('is the app name without a file', () => {
    expect(titleFor(EMPTY)).toBe('Alva');
  });
});

describe('noticeText', () => {
  it('is the error message', () => {
    expect(noticeText({ file: null, error: 'Could not read x', bench: null })).toBe('Could not read x');
  });

  it('is empty when there is no error', () => {
    expect(noticeText(EMPTY)).toBe('');
  });
});

describe('benchmark info', () => {
  it('accepts a probe with its steps', () => {
    const p = { file: null, error: null, bench: { scenario: 'probe', steps: 'raw,theme:dark' } };
    expect(readBoot({ __ALVA_BOOT__: p }).bench).toEqual({ scenario: 'probe', steps: 'raw,theme:dark' });
  });

  it('rejects a scenario it does not know', () => {
    expect(readBoot({ __ALVA_BOOT__: { file: null, error: null, bench: { scenario: 'nonsense' } } }).bench).toBeNull();
  });
});
