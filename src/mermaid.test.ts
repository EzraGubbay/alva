import { describe, expect, it, vi } from 'vitest';

let configuredTheme = 'neutral';
const events: string[] = [];

vi.mock('mermaid', () => ({
  default: {
    initialize(opts: { theme?: string }) {
      configuredTheme = opts.theme ?? 'neutral';
      events.push(`init:${configuredTheme}`);
    },
    async render(_id: string, text: string) {
      const themeAtStart = configuredTheme;
      await new Promise((done) => setTimeout(done, 10));
      events.push(`render:${text}:${themeAtStart}->${configuredTheme}`);
      return { svg: `<svg data-theme="${configuredTheme}">${text}</svg>` };
    },
  },
}));

import { drawDiagrams } from './mermaid';

function container(...diagrams: string[]): HTMLElement {
  const root = document.createElement('div');
  for (const source of diagrams) {
    const pre = document.createElement('pre');
    pre.className = 'mermaid';
    pre.textContent = source;
    root.append(pre);
  }
  return root;
}

describe('drawDiagrams', () => {
  it('draws one batch at a time so a light PDF export and a dark view never mix themes', async () => {
    events.length = 0;
    const darkView = container('d1', 'd2');
    const lightPrint = container('p1');

    await Promise.all([
      drawDiagrams(darkView, () => true, 'dark'),
      drawDiagrams(lightPrint, () => true, 'light'),
    ]);

    expect(events).toEqual([
      'init:dark',
      'render:d1:dark->dark',
      'render:d2:dark->dark',
      'init:neutral',
      'render:p1:neutral->neutral',
    ]);
    expect(darkView.querySelectorAll('svg[data-theme="dark"]')).toHaveLength(2);
    expect(lightPrint.querySelectorAll('svg[data-theme="neutral"]')).toHaveLength(1);
  });
});
