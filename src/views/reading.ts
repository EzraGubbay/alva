import { classifyLink, type LinkTarget } from '../links';
import type { Rendered } from '../render/document';
import { anchorId, sanitize } from '../render/sanitize';

/**
 * A step that finishes a shown document: typesetting math, drawing diagrams, loading images. `current` turns
 * false when a newer document has been shown since, and the step should stop touching the page.
 */
export type AfterShow = (root: HTMLElement, rendered: Rendered, current: () => boolean) => Promise<void> | void;

export interface ReadingView {
  /** The scrolling element. */
  element: HTMLElement;
  /** Puts a rendered document on screen. Resolves when its after-show steps have finished. */
  show(rendered: Rendered, options?: { resetScroll?: boolean }): Promise<void>;
  /** Runs the after-show steps again on what is showing (after a theme or macro change). */
  refresh(): Promise<void>;
  /** The element a `#fragment` link points at. */
  heading(id: string): HTMLElement | null;
  scrollFraction(): number;
  setScrollFraction(fraction: number): void;
}

export function createReadingView(
  host: HTMLElement,
  onLink: (target: LinkTarget) => void,
  afterShow: AfterShow[] = [],
): ReadingView {
  const body = document.createElement('article');
  body.className = 'reading-body';
  host.replaceChildren(body);
  let shown: Rendered | null = null;
  let generation = 0;

  // Reading is read-only and nothing in a document may navigate the app's own page.
  host.addEventListener('click', (event) => {
    const anchor = (event.target as Element | null)?.closest?.('a');
    if (!anchor || !host.contains(anchor)) return;
    event.preventDefault();
    onLink(classifyLink({ href: anchor.getAttribute('href'), wikilink: anchor.getAttribute('data-wikilink') }));
  });

  async function finish(rendered: Rendered): Promise<void> {
    const mine = ++generation;
    const current = () => mine === generation;
    for (const step of afterShow) {
      if (!current()) return;
      await step(body, rendered, current);
    }
  }

  const range = () => Math.max(0, host.scrollHeight - host.clientHeight);

  return {
    element: host,
    show(rendered, options = {}) {
      shown = rendered;
      body.innerHTML = sanitize(rendered.html);
      if (rendered.frontMatter?.trim()) {
        const block = document.createElement('pre');
        block.className = 'front-matter';
        block.textContent = rendered.frontMatter;
        body.prepend(block);
      }
      if (options.resetScroll) host.scrollTop = 0;
      return finish(rendered);
    },
    refresh: () => (shown ? finish(shown) : Promise.resolve()),
    heading: (id) => body.querySelector<HTMLElement>(`[id="${CSS.escape(anchorId(id))}"]`),
    scrollFraction: () => (range() === 0 ? 0 : host.scrollTop / range()),
    setScrollFraction(fraction) {
      host.scrollTop = fraction * range();
    },
  };
}
