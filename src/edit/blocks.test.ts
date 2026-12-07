import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { language } from '../editor';
import { blockField } from './blocks';
import { reveal, setFocused } from './reveal';

/** The blocks shown as their result (`=`) or with a live preview under their source (`+`), by kind and source. */
function blocks(doc: string, caret?: number): string[] {
  let state = EditorState.create({ doc, extensions: [language, reveal, blockField] });
  ensureSyntaxTree(state, doc.length, 1e9);
  state = state.update({ effects: setFocused.of(caret !== undefined), selection: { anchor: caret ?? 0 }, userEvent: 'select' }).state;
  const out: string[] = [];
  const cursor = state.field(blockField).deco.iter();
  for (; cursor.value; cursor.next()) {
    const widget = cursor.value.spec.widget as { kind?: string; source: string; preview?: boolean };
    if (!widget.kind) out.push(`=table:${widget.source}@${cursor.from}-${cursor.to}`);
    else out.push(`${widget.preview ? '+' : '='}${widget.kind}:${widget.source}@${cursor.from}-${cursor.to}`);
  }
  return out;
}

describe('blocks shown as their result', () => {
  const doc = 'a\n\n$$\nx = 1\n$$\n\nb';
  it('display math is typeset away from the caret', () => {
    expect(blocks(doc)).toEqual(['=math:x = 1@3-14']);
    expect(blocks(doc, 0)).toEqual(['=math:x = 1@3-14']);
  });
  it('and is source with a live formula below while the caret is in it', () => {
    expect(blocks(doc, 8)).toEqual(['+math:x = 1@14-14']);
    expect(blocks(doc, 3)).toEqual(['+math:x = 1@14-14']);
    expect(blocks(doc, 14)).toEqual(['+math:x = 1@14-14']);
  });
  it('bracket fences work the same way', () => {
    expect(blocks('\\[\ny\n\\]')).toEqual(['=math:y@0-7']);
  });
  it('Mermaid and algorithm blocks are drawn, other code is not', () => {
    expect(blocks('```mermaid\ngraph TD; A-->B\n```\n\n```algorithm\nreturn x\n```\n\n```js\nlet a\n```')).toEqual([
      '=mermaid:graph TD; A-->B@0-30',
      '=algorithm:return x@32-57',
    ]);
    expect(blocks('```mermaid\ngraph TD; A-->B\n```', 12)).toEqual(['+mermaid:graph TD; A-->B@30-30']);
    expect(blocks('```algorithm\nreturn x\n```', 14)).toEqual([]);
  });
  it('HTML is rendered, and source only with the caret in it', () => {
    expect(blocks('<div align="center">\nhi\n</div>')).toEqual(['=html:<div align="center">\nhi\n</div>@0-30']);
    expect(blocks('<div align="center">\nhi\n</div>', 5)).toEqual([]);
  });
  it('a block inside a quote or a list loses the marks in front of its lines', () => {
    expect(blocks('> $$\n> x\n> $$')).toEqual(['=math:x@2-13']);
    expect(blocks('- item\n\n  $$\n  y\n  $$')).toEqual(['=math:y@10-21']);
  });
  it('a table is always drawn, also with the caret next to it', () => {
    const doc = '| a | b |\n|---|---|\n| 1 | 2 |';
    expect(blocks(`x\n\n${doc}`)).toEqual([`=table:${doc}@3-${3 + doc.length}`]);
    expect(blocks(`x\n\n${doc}`, 3)).toEqual([`=table:${doc}@3-${3 + doc.length}`]);
  });
  it('an unfinished or empty block stays as source', () => {
    expect(blocks('$$\nx = 1')).toEqual([]);
    expect(blocks('$$\n\n$$')).toEqual([]);
  });
});
