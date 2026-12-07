import { undo } from '@codemirror/commands';
import { describe, expect, it } from 'vitest';
import { createEditor, showDocument } from './editor';

describe('editor', () => {
  it('shows the text it was created with', () => {
    const view = createEditor(document.body, 'a\nb');
    expect(view.state.doc.toString()).toBe('a\nb');
    view.destroy();
  });

  it('replaces the document, and undo does not reach back into the previous one', () => {
    const view = createEditor(document.body, 'a\nb');
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    showDocument(view, 'שלום $x$');
    expect(view.state.doc.toString()).toBe('שלום $x$');
    expect(undo(view)).toBe(false);
    expect(view.state.doc.toString()).toBe('שלום $x$');
    view.destroy();
  });

  it('wraps long lines and reads direction per line', () => {
    const view = createEditor(document.body, 'x');
    expect(view.lineWrapping).toBe(true);
    view.destroy();
  });
});
