import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import { createState } from '../editor';
import { format } from './commands';
import { enter, indentItems, removeLevel } from './live';

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
});

/** An editor on `doc`, where `|` marks the caret or the two ends of the selection. */
function editor(doc: string): EditorView {
  const anchor = doc.indexOf('|');
  const rest = doc.slice(0, anchor) + doc.slice(anchor + 1);
  const head = rest.indexOf('|');
  const text = head === -1 ? rest : rest.slice(0, head) + rest.slice(head + 1);
  const view = new EditorView({ state: createState(text), parent: document.createElement('div') });
  view.dispatch({ selection: { anchor, head: head === -1 ? anchor : head } });
  views.push(view);
  return view;
}

/** The document with the caret or selection marked. */
function result(view: EditorView): string {
  const { from, to } = view.state.selection.main;
  const text = view.state.doc.toString();
  return from === to ? `${text.slice(0, from)}|${text.slice(from)}` : `${text.slice(0, from)}|${text.slice(from, to)}|${text.slice(to)}`;
}

const after = (doc: string, act: (view: EditorView) => unknown) => {
  const view = editor(doc);
  act(view);
  return result(view);
};

describe('Backspace where the text of a line starts', () => {
  it('turns a list item into plain text', () => {
    expect(after('- |one', removeLevel)).toBe('|one');
    expect(after('- [ ] |one', removeLevel)).toBe('|one');
  });
  it('moves a nested item out one level', () => {
    expect(after('- a\n  - |b', removeLevel)).toBe('- a\n- |b');
    expect(after('1. a\n   - b\n     - |c', removeLevel)).toBe('1. a\n   - b\n   - |c');
  });
  it('takes one quote level away', () => {
    expect(after('> |one', removeLevel)).toBe('|one');
    expect(after('> > |one', removeLevel)).toBe('> |one');
  });
  it('leaves ordinary text to the editor', () => {
    const view = editor('- o|ne');
    expect(removeLevel(view)).toBe(false);
  });
});

describe('the caret stays out of the structure of a line', () => {
  it('moves to where the text starts', () => {
    const view = editor('x\n- one|');
    view.dispatch({ selection: { anchor: 2 } });
    expect(result(view)).toBe('x\n- |one');
    view.dispatch({ selection: { anchor: 3 } });
    expect(result(view)).toBe('x\n- |one');
  });
});

describe('lists', () => {
  it('Enter continues a list and ends it on an empty item', () => {
    expect(after('- one|', enter)).toBe('- one\n- |');
    expect(after('1. one|', enter)).toBe('1. one\n2. |');
    expect(after('- one\n- |', enter)).toBe('- one\n|');
    expect(after('- a\n  - |', enter)).toBe('- a\n- |');
    expect(after('> one|', enter)).toBe('> one\n> |');
  });
  it('Tab and Shift-Tab move an item in and out', () => {
    expect(after('- a\n- |b', (view) => indentItems(view, true))).toBe('- a\n  - |b');
    expect(after('- a\n  - |b', (view) => indentItems(view, false))).toBe('- a\n- |b');
    expect(after('1. a\n2. |b', (view) => indentItems(view, true))).toBe('1. a\n   2. |b');
  });
});

describe('format commands', () => {
  it.each([
    ['fmt-bold', 'a |b| c', 'a **|b|** c'],
    ['fmt-bold', 'a **|b|** c', 'a |b| c'],
    ['fmt-bold', 'a | c', 'a **|** c'],
    ['fmt-italic', 'a |b| c', 'a *|b|* c'],
    ['fmt-strike', 'a |b| c', 'a ~~|b|~~ c'],
    ['fmt-highlight', 'a |b| c', 'a ==|b|== c'],
    ['fmt-code', 'a |b| c', 'a `|b|` c'],
    ['fmt-math', 'a |x| c', 'a $|x|$ c'],
    ['fmt-math', 'a | c', 'a $|$ c'],
    ['fmt-math-line', 'a |x| c', 'a $$|x|$$ c'],
    ['fmt-math-block', '|x|', '$$\n|x|\n$$'],
    ['fmt-link', 'a |b| c', 'a [b](|) c'],
    ['fmt-link', 'a | c', 'a [|]() c'],
    ['fmt-h2', 'Ti|tle', '## Ti|tle'],
    ['fmt-h1', '### Ti|tle', '# Ti|tle'],
    ['fmt-paragraph', '## Ti|tle', 'Ti|tle'],
    ['fmt-heading-up', '## Ti|tle', '# Ti|tle'],
    ['fmt-heading-down', '## Ti|tle', '### Ti|tle'],
    ['fmt-quote', 'o|ne', '> o|ne'],
    ['fmt-quote', '> o|ne', 'o|ne'],
    ['fmt-bullet', 'o|ne', '- o|ne'],
    ['fmt-bullet', '- o|ne', 'o|ne'],
    ['fmt-numbered', '- o|ne', '1. o|ne'],
    ['fmt-task', 'o|ne', '- [ ] o|ne'],
    ['fmt-bullet', '> o|ne', '> - o|ne'],
    ['label-theorem', '|', '**Theorem:** |'],
    ['fmt-rule', 'a\n\n|', 'a\n\n---\n|'],
    ['fmt-rule', 'a\n|', 'a\n\n---\n|'],
  ])('%s on %s', (id, before, expected) => {
    expect(after(before, (view) => format(view, id))).toBe(expected);
  });
  it('numbers the selected lines', () => {
    expect(after('|a\nb|', (view) => format(view, 'fmt-numbered'))).toBe('1. |a\n2. b|');
  });
});
