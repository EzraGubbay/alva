// Mermaid diagrams, loaded the first time a document has one.
let loading: Promise<typeof import('mermaid')> | null = null;
let drawn = 0;

/**
 * Draws every `pre.mermaid` under `root` in the current theme. A diagram with a mistake keeps showing its source
 * and the others are still drawn.
 */
export async function drawDiagrams(root: HTMLElement, current: () => boolean): Promise<void> {
  const blocks = [...root.querySelectorAll<HTMLElement>('pre.mermaid')];
  if (blocks.length === 0) return;
  loading ??= import('mermaid');
  const { default: mermaid } = await loading;
  const dark = document.documentElement.dataset.theme === 'dark';
  mermaid.initialize({
    startOnLoad: false,
    theme: dark ? 'dark' : 'neutral',
    securityLevel: 'strict',
    fontFamily: 'var(--eg-font-ui)',
  });
  for (const block of blocks) {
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
