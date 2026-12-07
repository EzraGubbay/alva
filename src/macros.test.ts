import { describe, expect, it } from 'vitest';
import { DEFAULT_MACROS, macroDefinitions } from './macros';

describe('macroDefinitions', () => {
  it('reads the macros Alva ships with', () => {
    expect(macroDefinitions(DEFAULT_MACROS).names).toEqual(['argmin', 'argmax', 'KL']);
  });

  it('drops a broken line and keeps its neighbours', () => {
    const { names, block } = macroDefinitions(
      '% my macros\n\\newcommand{\\R}{\\mathbb{R}}\n\\newcommand{\\bad}{\n\nnot a macro\n\\renewcommand{\\vec}[1]{\\mathbf{#1}} % bold\n\\newcommand\\N{\\mathbb{N}}',
    );
    expect(names).toEqual(['R', 'vec', 'N']);
    expect(block).toBe('\\newcommand{\\R}{\\mathbb{R}}\n\\renewcommand{\\vec}[1]{\\mathbf{#1}}\n\\newcommand\\N{\\mathbb{N}}');
  });

  it('keeps an escaped percent sign', () => {
    expect(macroDefinitions('\\newcommand{\\pct}{100\\%}').block).toBe('\\newcommand{\\pct}{100\\%}');
  });
});
