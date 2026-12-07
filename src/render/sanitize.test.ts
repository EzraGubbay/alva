import { describe, expect, it } from 'vitest';
import { anchorId, sanitize } from './sanitize';

describe('sanitize', () => {
  it('removes everything that can run code or change the page', () => {
    const out = sanitize(
      '<p onclick="x()">a</p><script>x()</script><style>p{}</style><iframe src="x"></iframe>' +
        '<form action="/x"><input name="q"><button>go</button><textarea></textarea><select></select></form>' +
        '<img src="x.png" onerror="y()"><p style="position:fixed">z</p><object data="x"></object><embed src="x">' +
        '<link rel="stylesheet" href="x"><meta http-equiv="refresh" content="0"><base href="//evil">' +
        '<a href="javascript:x()">j</a><svg><script>x()</script></svg>',
    );
    for (const bad of [
      'onclick', '<script', '<style', '<iframe', '<form', '<button', '<textarea', '<select', 'name="q"',
      'onerror', 'position', '<object', '<embed', '<link', '<meta', '<base', 'javascript:',
    ]) {
      expect(out).not.toContain(bad);
    }
    expect(out).toContain('<p>a</p>');
    expect(out).toContain('<p>z</p>');
  });

  it('keeps what the pipeline produces', () => {
    const out = sanitize(
      '<li style="--indent:2">k</li><span class="math math-inline">\\(x<y\\)</span>' +
        '<h2 id="a" dir="auto">t</h2><a href="#wiki:N" data-wikilink="N" class="wikilink">N</a>' +
        '<pre class="mermaid">graph TD; A-->B</pre><mark>m</mark><kbd>k</kbd><details><summary>s</summary></details>' +
        '<img src="https://example.com/a.png" alt="a"><div class="callout callout-theorem" data-callout="theorem">c</div>',
    );
    for (const good of [
      'style="--indent:2"', 'class="math math-inline"', 'id="user-content-a"', 'dir="auto"', 'data-wikilink="N"',
      '<pre class="mermaid">', '<mark>m</mark>', '<kbd>k</kbd>', '<summary>s</summary>', 'alt="a"',
      'data-callout="theorem"',
    ]) {
      expect(out).toContain(good);
    }
  });

  it('keeps checkboxes, but never lets them be clicked', () => {
    const out = sanitize('<ul><li><input type="checkbox" checked> a</li><li><input type="checkbox"> b</li></ul>');
    const host = document.createElement('div');
    host.innerHTML = out;
    const boxes = [...host.querySelectorAll('input')];
    expect(boxes).toHaveLength(2);
    expect(boxes.every((box) => box.type === 'checkbox' && box.disabled)).toBe(true);
    expect(boxes[0]?.checked).toBe(true);
  });

  it('prefixes ids, so a heading cannot pass for one of the app\'s own elements', () => {
    expect(sanitize('<h1 id="editor">Editor</h1><h2 id="title">Title</h2>')).toBe(
      '<h1 id="user-content-editor">Editor</h1><h2 id="user-content-title">Title</h2>',
    );
    expect(anchorId('title')).toBe('user-content-title');
  });

  it('drops a style attribute that is more than a line indent', () => {
    expect(sanitize('<li style="--indent:2;position:fixed">k</li>')).toBe('<li>k</li>');
  });
});
