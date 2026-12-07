import { describe, expect, it } from 'vitest';
import { renderDocument } from './document';

describe('renderDocument', () => {
  it('renders the body and returns the front matter separately', async () => {
    const r = await renderDocument('---\ntitle: T\n---\n# H\n\n<kbd>x</kbd> $a$\n\n```mermaid\ngraph TD; A-->B\n```');
    expect(r.frontMatter).toBe('title: T');
    expect(r.html).toContain('<h1');
    expect(r.html).not.toContain('title: T');
    expect(r.hasMath).toBe(true);
    expect(r.hasMermaid).toBe(true);
  });

  it('passes embedded HTML through', async () => {
    const r = await renderDocument('Press <kbd>x</kbd>.\n\n<details><summary>More</summary>\n\nInside **bold**.\n\n</details>');
    expect(r.html).toContain('<kbd>x</kbd>');
    expect(r.html).toContain('<summary dir="auto">More</summary>');
    expect(r.html).toContain('<strong>bold</strong>');
  });

  it('checks link and image addresses in embedded HTML too', async () => {
    const r = await renderDocument('<a href="javascript:alert(1)">x</a> <img src="javascript:alert(1)">');
    expect(r.html).not.toContain('javascript:');
  });

  it('says when a document has no math or diagrams', async () => {
    const r = await renderDocument('plain *text*');
    expect(r).toMatchObject({ frontMatter: null, hasMath: false, hasMermaid: false });
  });

  it('still renders math inside embedded HTML blocks', async () => {
    const r = await renderDocument('<div>\n\n$x^2$\n\n</div>');
    expect(r.html).toContain('class="math math-inline"');
  });
});
