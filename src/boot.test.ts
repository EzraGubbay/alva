import { describe, expect, it } from 'vitest';
import { nameOf, readBoot, readPayload } from './boot';

const file = { path: '/a/b c.md', text: 'hi', bom: false, readOnly: false, modified: 5 };

describe('readBoot', () => {
  it('reads files, settings and macros', () => {
    const boot = readBoot({
      __ALVA_BOOT__: {
        files: [file],
        errors: ['Could not read x'],
        bench: { scenario: 'probe', steps: 'raw' },
        settings: { theme: 'dark', textScale: 1.25 },
        macros: '\\newcommand{\\R}{\\mathbb{R}}',
        macrosPath: '/c/macros.tex',
      },
    });
    expect(boot.files).toEqual([file]);
    expect(boot.errors).toEqual(['Could not read x']);
    expect(boot.bench).toEqual({ scenario: 'probe', steps: 'raw' });
    expect(boot.settings).toEqual({ theme: 'dark', textScale: 1.25 });
    expect(boot.macrosPath).toBe('/c/macros.tex');
  });

  it.each([undefined, null, 5, 'x', { files: 'no', settings: { theme: 'pink', textScale: 'big' }, bench: { scenario: 'nonsense' } }])(
    'gives an empty window for %j',
    (value) => {
      expect(readBoot({ __ALVA_BOOT__: value })).toEqual({
        files: [],
        errors: [],
        bench: null,
        active: null,
        settings: { theme: 'system', textScale: 1 },
        macros: null,
        macrosPath: null,
      });
    },
  );

  it('drops a malformed file and keeps the good ones', () => {
    expect(readPayload({ files: [{ path: 5 }, file], errors: [] }).files).toEqual([file]);
  });
});

describe('nameOf', () => {
  it('is the last part of the path, or Untitled', () => {
    expect(nameOf('/a/b c.md')).toBe('b c.md');
    expect(nameOf(null)).toBe('Untitled');
  });
});
