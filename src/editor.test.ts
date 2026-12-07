import { undo } from '@codemirror/commands';
import { afterEach, describe, expect, it } from 'vitest';
import { createEditor as create, createState, modeOf, setEditorMode, showDocument } from './editor';

// jsdom has no layout, so a view is taken down before it gets to measure itself.
const views: ReturnType<typeof create>[] = [];
function createEditor(...args: Parameters<typeof create>) {
  const view = create(...args);
  views.push(view);
  return view;
}
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
});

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

  it('keeps the text, the caret and undo when switching between Edit and Raw', () => {
    const view = createEditor(document.createElement('div'), 'one');
    view.dispatch({ changes: { from: 3, insert: '!' }, selection: { anchor: 2 } });
    expect(modeOf(view.state)).toBe('edit');
    setEditorMode(view, 'raw');
    expect(modeOf(view.state)).toBe('raw');
    expect(view.state.selection.main.head).toBe(2);
    undo(view);
    expect(view.state.doc.toString()).toBe('one');
  });
});
