import { undo } from '@codemirror/commands';
import { describe, expect, it } from 'vitest';
import { createEditor, createState, showDocument } from './editor';

describe('editor', () => {
  it('holds the text it was given', () => {
    const view = createEditor(document.createElement('div'), '# Title\n\nשלום $x^2$\n');
    expect(view.state.doc.toString()).toBe('# Title\n\nשלום $x^2$\n');
  });

  it('keeps undo history apart for each document', () => {
    const view = createEditor(document.createElement('div'), 'first');
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    showDocument(view, 'second');
    undo(view);
    expect(view.state.doc.toString()).toBe('second');
  });

  it('keeps a state usable after another one was shown', () => {
    const view = createEditor(document.createElement('div'), 'one');
    view.dispatch({ changes: { from: 3, insert: '!' } });
    const first = view.state;
    view.setState(createState('two'));
    view.setState(first);
    undo(view);
    expect(view.state.doc.toString()).toBe('one');
  });
});
