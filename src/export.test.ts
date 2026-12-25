import { describe, expect, it } from 'vitest';
import { preparePrintLinks, withPrintVersion } from './export';
import { renderDocument } from './render/document';
import { renderMarkdown } from './render/markdown';
import { sanitize } from './render/sanitize';

describe('preparePrintLinks', () => {
  it('keeps web and heading links, and drops those that lead nowhere from a PDF', () => {
    const root = document.createElement('div');
    root.innerHTML =
      '<h1 id="user-content-part">Part</h1><a href="https://e.com">w</a><a href="#part">h</a><a href="#user-content-part">f</a>' +
      '<a href="other.md">l</a><a href="#wiki:X" data-wikilink="X">k</a><a href="#gone">g</a><a href="#">e</a><a href="#%E0%A4%A">b</a>';
    preparePrintLinks(root);
    expect([...root.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      'https://e.com', '#user-content-part', '#user-content-part', null, null, null, null, null,
    ]);
  });

  it('matches percent-encoded links to Hebrew headings and gives them an ASCII id WebKit can link in PDF', async () => {
    const root = document.createElement('div');
    root.innerHTML = sanitize(await renderMarkdown('# מבוא ורקע\n\n[ראשון](#מבוא-ורקע) [שני](#מבוא-ורקע)'));
    preparePrintLinks(root);
    const headingId = root.querySelector('h1')?.id;
    expect(headingId).toMatch(/^[\w-]+$/);
    expect([...root.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      `#${headingId}`,
      `#${headingId}`,
    ]);
  });
});

describe('withPrintVersion', () => {
  it('prepares the light print article using the supplied renderer and removes it afterwards', async () => {
    let seenTheme: string | undefined;
    let detailsOpen = false;
    let linkMatchesHeading = false;
    await withPrintVersion(
      '---\ntitle: Hidden\n---\n\n# מבוא\n\n[קישור](#מבוא)\n\n> [!proof]- Proof\n> Done.',
      async () => {},
      async () => {
        const el = document.getElementById('print');
        seenTheme = el?.dataset.theme;
        detailsOpen = el?.querySelector('details')?.open ?? false;
        const headingId = el?.querySelector('h1')?.id;
        linkMatchesHeading = Boolean(headingId && el?.querySelector('a')?.getAttribute('href') === `#${headingId}`);
        expect(el?.textContent).not.toContain('Hidden');
      },
      renderDocument,
    );
    expect(seenTheme).toBe('light');
    expect(detailsOpen).toBe(true);
    expect(linkMatchesHeading).toBe(true);
    expect(document.getElementById('print')).toBeNull();
  });
});
