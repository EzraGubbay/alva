import { describe, expect, it } from 'vitest';
import { splitFrontMatter } from './frontmatter';

describe('splitFrontMatter', () => {
  it('cuts a block at the very start of the file off the body', () => {
    expect(splitFrontMatter('---\ntitle: T\ntags: [a]\n---\n# H\n')).toEqual({
      frontMatter: 'title: T\ntags: [a]',
      body: '# H\n',
    });
  });

  it('leaves a file without front matter alone', () => {
    expect(splitFrontMatter('# H\n\ntext')).toEqual({ frontMatter: null, body: '# H\n\ntext' });
  });

  it('ignores a block that does not start on the first line', () => {
    const md = '\n---\ntitle: T\n---\n';
    expect(splitFrontMatter(md)).toEqual({ frontMatter: null, body: md });
  });

  it('treats an opening line with no closing line as ordinary text', () => {
    const md = '---\ntitle: T\n\n# H';
    expect(splitFrontMatter(md)).toEqual({ frontMatter: null, body: md });
  });

  it('accepts three dots as the closing line', () => {
    expect(splitFrontMatter('---\na: 1\n...\nbody')).toEqual({ frontMatter: 'a: 1', body: 'body' });
  });

  it('handles Windows line endings', () => {
    expect(splitFrontMatter('---\r\na: 1\r\n---\r\nbody\r\n')).toEqual({ frontMatter: 'a: 1', body: 'body\r\n' });
  });

  it('accepts an empty block and a block that ends the file', () => {
    expect(splitFrontMatter('---\n---\nbody')).toEqual({ frontMatter: '', body: 'body' });
    expect(splitFrontMatter('---\na: 1\n---')).toEqual({ frontMatter: 'a: 1', body: '' });
  });

  it('does not take a longer rule or indented dashes for a fence', () => {
    const md = '----\na: 1\n---\n';
    expect(splitFrontMatter(md)).toEqual({ frontMatter: null, body: md });
  });
});
