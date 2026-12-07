import { beforeEach, describe, expect, it } from 'vitest';
import type { LinkTarget } from '../links';
import type { Rendered } from '../render/document';
import { createReadingView } from './reading';

const rendered = (html: string, more: Partial<Rendered> = {}): Rendered => ({
  frontMatter: null,
  html,
  hasMath: false,
  hasMermaid: false,
  ...more,
});

let host: HTMLElement;
let followed: LinkTarget[];
const view = () => createReadingView(host, (target) => followed.push(target));

beforeEach(() => {
  document.body.innerHTML = '<div id="reading"></div>';
  host = document.getElementById('reading') as HTMLElement;
  followed = [];
});

describe('reading view', () => {
  it('shows the rendered document', () => {
    view().show(rendered('<h1 id="t">Title</h1><p>Text</p>'));
    expect(host.querySelector('.reading-body h1')?.textContent).toBe('Title');
    expect(host.querySelector('.reading-body p')?.textContent).toBe('Text');
  });

  it('never lets a script or an event handler into the page', () => {
    view().show(rendered('<p onclick="x()">a</p><script>window.hacked = true</script><img src="x" onerror="y()">'));
    expect(host.querySelector('script')).toBeNull();
    expect(host.innerHTML).not.toContain('onclick');
    expect(host.innerHTML).not.toContain('onerror');
  });

  it('shows front matter as plain text above the document, only when there is some', () => {
    const reading = view();
    reading.show(rendered('<p>a</p>', { frontMatter: 'title: <b>T</b>' }));
    const block = host.querySelector('.reading-body > pre.front-matter');
    expect(block?.textContent).toBe('title: <b>T</b>');
    expect(block?.querySelector('b')).toBeNull();
    expect(block?.nextElementSibling?.tagName).toBe('P');
    reading.show(rendered('<p>a</p>'));
    expect(host.querySelector('.front-matter')).toBeNull();
    reading.show(rendered('<p>a</p>', { frontMatter: '  ' }));
    expect(host.querySelector('.front-matter')).toBeNull();
  });

  it('hands a clicked link to the app and does not navigate', () => {
    view().show(rendered('<p><a href="https://example.com"><em>site</em></a> <a href="#wiki:N" data-wikilink="N">N</a></p>'));
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    host.querySelector('em')?.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    host.querySelector<HTMLElement>('a[data-wikilink]')?.click();
    expect(followed).toEqual([
      { kind: 'external', url: 'https://example.com' },
      { kind: 'wiki', name: 'N' },
    ]);
  });

  it('keeps checkboxes from being toggled', () => {
    view().show(rendered('<ul><li class="task-list-item"><input type="checkbox"> a</li></ul>'));
    expect(host.querySelector('input')?.disabled).toBe(true);
  });

  it('finds the heading a fragment link points at', () => {
    const reading = view();
    reading.show(rendered('<h2 id="part-two">Part two</h2>'));
    expect(reading.heading('part-two')?.textContent).toBe('Part two');
    expect(reading.heading('missing')).toBeNull();
  });

  it('runs the after-show steps on the new content, and only the latest ones finish', async () => {
    const seen: string[] = [];
    const reading = createReadingView(host, () => {}, [
      async (root, _r, current) => {
        await Promise.resolve();
        if (current()) seen.push(root.textContent ?? '');
      },
    ]);
    const first = reading.show(rendered('<p>one</p>'));
    const second = reading.show(rendered('<p>two</p>'));
    await Promise.all([first, second]);
    expect(seen).toEqual(['two']);
  });
});
