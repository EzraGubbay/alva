// The print version of a document: what Export as PDF puts on paper. It is always light and in its own text size,
// whatever the window shows.
import { drawDiagrams } from './mermaid';
import { typeset } from './math';
import { renderer } from './render/client';
import type { Rendered } from './render/document';
import { anchorId, sanitize } from './render/sanitize';

const always = () => true;

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Links that mean something outside the app stay; a link to another local file would lead nowhere from a PDF. */
export function preparePrintLinks(root: HTMLElement): void {
  const targets = new Map<string, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>('[id]')) {
    if (el.id) targets.set(el.id, el);
  }
  let nextId = 0;
  for (const anchor of root.querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href') ?? '';
    if (/^(https?|mailto):/i.test(href)) continue;
    if (href.startsWith('#') && href.length > 1 && !anchor.hasAttribute('data-wikilink')) {
      const raw = href.slice(1);
      const id = decode(raw);
      // Footnotes already carry the prefix that sanitising gives every id; non-ASCII headings keep decoded ids.
      const target = [raw, anchorId(raw), id, anchorId(id)]
        .map((name) => targets.get(name))
        .find((el): el is HTMLElement => el !== undefined);
      if (target) {
        // WebKit only writes an internal PDF destination when the URL fragment matches `id` without percent-encoding,
        // so a non-ASCII id gets an ASCII stand-in on the print copy.
        if (!/^[\w-]+$/.test(target.id)) {
          let standIn = '';
          do {
            standIn = `user-content-h-${++nextId}`;
          } while (targets.has(standIn));
          target.id = standIn;
        }
        anchor.setAttribute('href', `#${target.id}`);
        continue;
      }
    }
    anchor.removeAttribute('href');
  }
}

/** Shrinks a formula that is wider than the page, which would otherwise be cut off at the edge. */
function fitFormulas(root: HTMLElement): void {
  for (const block of root.querySelectorAll<HTMLElement>('.math-display')) {
    const formula = block.querySelector<HTMLElement>('mjx-math');
    const width = formula?.getBoundingClientRect().width ?? 0;
    if (width > block.clientWidth) block.style.fontSize = `${Math.floor((block.clientWidth / width) * 98)}%`;
  }
}

/** An image that never answers must not hold up the export. */
const settled = (img: HTMLImageElement) =>
  Promise.race([img.decode?.().catch(() => {}), new Promise((done) => setTimeout(done, 10_000))]);

/**
 * Puts the print version of a document in the page, out of sight, runs `print`, and takes it away again.
 * `loadImages` fills in the local images.
 */
export async function withPrintVersion(
  md: string,
  loadImages: (root: HTMLElement) => Promise<void>,
  print: () => Promise<void>,
  render: (md: string) => Promise<Rendered> = (text) => renderer.render(text, { keep: true }),
): Promise<void> {
  const rendered = await render(md);
  const root = document.createElement('article');
  root.id = 'print';
  root.className = 'folio reading-body';
  root.dataset.theme = 'light';
  root.innerHTML = sanitize(rendered.html);
  for (const details of root.querySelectorAll('details')) details.open = true;
  preparePrintLinks(root);
  // First in the page, so a link inside the document finds its heading here and not in the Reading view.
  document.body.prepend(root);
  try {
    await loadImages(root);
    // Math inside an algorithm is not part of the document's own math flag.
    if (rendered.hasMath || root.querySelector('.algorithm')) await typeset(root, always);
    if (rendered.hasMermaid) await drawDiagrams(root, always, 'light');
    await Promise.all([...root.querySelectorAll('img[src]')].map((img) => settled(img as HTMLImageElement)));
    await document.fonts?.ready;
    fitFormulas(root);
    await print();
  } finally {
    root.remove();
  }
}
