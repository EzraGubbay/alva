import { describe, expect, it } from 'vitest';
import { classifyLink } from './links';

const link = (href: string | null, wikilink: string | null = null) => classifyLink({ href, wikilink });

describe('classifyLink', () => {
  it.each([
    ['https://example.com/a?b=1', { kind: 'external', url: 'https://example.com/a?b=1' }],
    ['HTTP://example.com', { kind: 'external', url: 'HTTP://example.com' }],
    ['mailto:someone@example.com', { kind: 'external', url: 'mailto:someone@example.com' }],
    ['#intro', { kind: 'anchor', id: 'intro' }],
    ['#%D7%A9%D7%9C%D7%95%D7%9D', { kind: 'anchor', id: 'שלום' }],
    ['#wiki:My%20Note', { kind: 'wiki', name: 'My Note' }],
    ['notes/b.md', { kind: 'file', href: 'notes/b.md' }],
    ['../c.md#h', { kind: 'file', href: '../c.md#h' }],
    ['/abs/d.md', { kind: 'file', href: '/abs/d.md' }],
    ['javascript:alert(1)', { kind: 'none' }],
    ['file:///etc/passwd', { kind: 'none' }],
    ['', { kind: 'none' }],
    ['#', { kind: 'none' }],
  ])('%s', (href, expected) => {
    expect(link(href)).toEqual(expected);
  });

  it('has no target without an address', () => {
    expect(link(null)).toEqual({ kind: 'none' });
  });

  it('prefers the wiki name the pipeline recorded', () => {
    expect(link('#wiki:x', 'Real Name')).toEqual({ kind: 'wiki', name: 'Real Name' });
  });

  it('survives a badly encoded fragment', () => {
    expect(link('#100%')).toEqual({ kind: 'anchor', id: '100%' });
  });
});
