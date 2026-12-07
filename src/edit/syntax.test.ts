import { describe, expect, it } from 'vitest';
import { language } from '../editor';

const parser = language.language.parser;

/** The named nodes of a document, each with its text. */
function nodes(doc: string, ...names: string[]): string[] {
  const out: string[] = [];
  parser.parse(doc).iterate({
    enter(node) {
      if (names.includes(node.name)) out.push(`${node.name}:${doc.slice(node.from, node.to)}`);
    },
  });
  return out;
}

describe('math', () => {
  it('finds inline math in all four spellings', () => {
    expect(nodes('a $x^2$ b \\(y\\) c $$z$$ d \\[w\\]', 'InlineMath', 'InlineDisplayMath')).toEqual([
      'InlineMath:$x^2$',
      'InlineMath:\\(y\\)',
      'InlineDisplayMath:$$z$$',
      'InlineDisplayMath:\\[w\\]',
    ]);
  });

  it('keeps Markdown markers inside math as math', () => {
    expect(nodes('$a_1 * b_2 * c$ and *em*', 'InlineMath', 'Emphasis')).toEqual(['InlineMath:$a_1 * b_2 * c$', 'Emphasis:*em*']);
  });

  it('does not take a lone dollar sign or an escaped one for math', () => {
    expect(nodes('costs $5 today', 'InlineMath')).toEqual([]);
    expect(nodes('\\$5 and \\$6', 'InlineMath')).toEqual([]);
    expect(nodes('$a \\$ b$', 'InlineMath')).toEqual(['InlineMath:$a \\$ b$']);
  });

  it('finds display blocks fenced by dollars or brackets', () => {
    expect(nodes('text\n\n$$\na = b\n$$\n\n\\[\nc\n\\]\nafter', 'MathBlock')).toEqual([
      'MathBlock:$$\na = b\n$$',
      'MathBlock:\\[\nc\n\\]',
    ]);
  });

  it('runs an unclosed block to the end', () => {
    expect(nodes('$$\na = b', 'MathBlock')).toEqual(['MathBlock:$$\na = b']);
  });
});

describe('highlight and wiki links', () => {
  it('finds ==highlight==, with emphasis inside', () => {
    expect(nodes('a ==b **c**== d', 'Highlight', 'StrongEmphasis')).toEqual(['Highlight:==b **c**==', 'StrongEmphasis:**c**']);
    expect(nodes('a == b == c', 'Highlight')).toEqual([]);
  });

  it('finds wiki links, with and without a label', () => {
    expect(nodes('[[Name]] and [[Name|label]] and [link](u)', 'WikiLink', 'WikiLinkMark', 'Link')).toEqual([
      'WikiLink:[[Name]]',
      'WikiLinkMark:[[',
      'WikiLinkMark:]]',
      'WikiLink:[[Name|label]]',
      'WikiLinkMark:[[Name|',
      'WikiLinkMark:]]',
      'Link:[link](u)',
    ]);
  });
});

describe('front matter', () => {
  it('is a block only at the very start of the file', () => {
    expect(nodes('---\ntitle: T\n---\n# H', 'FrontMatter', 'ATXHeading1')).toEqual(['FrontMatter:---\ntitle: T\n---', 'ATXHeading1:# H']);
    expect(nodes('text\n\n---\ntitle: T\n---', 'FrontMatter')).toEqual([]);
    expect(nodes('---\ntitle: T\n', 'FrontMatter')).toEqual([]);
    expect(nodes('---\n\n# Title\n\n- a', 'ATXHeading1', 'BulletList')).toEqual(['ATXHeading1:# Title', 'BulletList:- a']);
  });
});
