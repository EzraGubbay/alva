// Mermaid diagrams, loaded the first time a document has one.
let loading: Promise<typeof import('mermaid')> | null = null;
let drawn = 0;
let last: Promise<unknown> = Promise.resolve();

/**
 * Runs Mermaid one batch at a time: its theme is global, so an export drawing in light colours while a dark view is
 * still drawing would otherwise mix their palettes.
 */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(work);
  last = mine.catch(() => {});
  return mine;
}

/**
 * Draws every `pre.mermaid` under `root` in the current theme, or in `theme`. A diagram with a mistake keeps showing
 * its source and the others are still drawn.
 */
export const drawDiagrams = (
  root: HTMLElement,
  current: () => boolean,
  theme = document.documentElement.dataset.theme,
): Promise<void> => inTurn(() => drawNow(root, current, theme));

async function drawNow(root: HTMLElement, current: () => boolean, theme: string | undefined): Promise<void> {
  if (!current()) return;
  const blocks = [...root.querySelectorAll<HTMLElement>('pre.mermaid')];
  if (blocks.length === 0) return;
  loading ??= import('mermaid');
  const { default: mermaid } = await loading;
  if (!current()) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: theme === 'dark' ? 'dark' : 'neutral',
    securityLevel: 'strict',
    fontFamily: 'var(--eg-font-ui)',
  });
  for (const block of blocks) {
    if (!current()) return;
    const id = `alva-mermaid-${++drawn}`;
    try {
      const { svg } = await mermaid.render(id, block.textContent ?? '');
      if (!current()) return;
      block.innerHTML = svg;
      block.dataset.rendered = 'true';
    } catch {
      block.dataset.rendered = 'error';
      // Mermaid leaves its error drawing in the page.
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  }
}
