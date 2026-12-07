import { describe, expect, it } from 'vitest';
import { normalize, restore } from './eol';

const FILES = {
  lf: 'one\ntwo\nthree\n',
  crlf: 'one\r\ntwo\r\nthree\r\n',
  mixed: 'one\r\ntwo\nthree\rfour\r\n',
  noTrailing: 'one\r\ntwo',
  empty: '',
  blankLines: '\n\n\r\n\r\n',
  onlyNewline: '\r\n',
};

describe('restore', () => {
  it.each(Object.entries(FILES))('gives an untouched %s file back byte for byte', (_name, file) => {
    expect(restore(file, normalize(file))).toBe(file);
  });

  it.each(Object.entries(FILES))('gives a %s file back after typing a character and deleting it', (_name, file) => {
    const text = normalize(file);
    const at = Math.min(2, text.length);
    const typed = `${text.slice(0, at)}x${text.slice(at)}`;
    const deleted = typed.slice(0, at) + typed.slice(at + 1);
    expect(restore(file, deleted)).toBe(file);
  });

  it('keeps the endings of lines around an edit, and gives new lines the usual one', () => {
    expect(restore('a\r\nb\r\nc\nd\r\n', 'a\nB\nnew\nc\nd\n')).toBe('a\r\nB\r\nnew\r\nc\nd\r\n');
  });

  it('uses the file ending when lines are added at the end of a file with no final newline', () => {
    expect(restore('a\r\nb', 'a\nb\nc')).toBe('a\r\nb\r\nc');
    expect(restore('a\r\nb', 'a\nb\n')).toBe('a\r\nb\r\n');
  });

  it('can remove the final newline', () => {
    expect(restore('a\r\nb\r\n', 'a\nb')).toBe('a\r\nb');
  });

  it('uses a plain newline in a file that had no line endings', () => {
    expect(restore('a', 'a\nb')).toBe('a\nb');
    expect(restore('', 'a\nb\n')).toBe('a\nb\n');
  });

  it('keeps endings when lines are deleted', () => {
    expect(restore('a\nb\r\nc\r\nd\n', 'a\nd\n')).toBe('a\nd\n');
    expect(restore('a\r\nb\nc\r\n', 'a\nc\n')).toBe('a\r\nc\r\n');
  });

  it('keeps repeated identical lines straight', () => {
    expect(restore('x\r\nx\nx\r\n', 'x\nx\nx\nx\n')).toBe('x\r\nx\nx\r\nx\r\n');
  });
});
