import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';

const theme = EditorView.theme({
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { caretColor: 'var(--eg-text)' },
  // CodeMirror draws its own caret, black by default and invisible on the dark theme.
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--eg-text)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
    { background: 'var(--eg-accent-soft)' },
});

const extensions: Extension[] = [
  history(),
  markdown(),
  EditorView.lineWrapping,
  // Hebrew lines read right to left while math and code stay left to right.
  EditorView.perLineTextDirection.of(true),
  keymap.of([...defaultKeymap, ...historyKeymap]),
  theme,
];

function stateFor(text: string): EditorState {
  return EditorState.create({ doc: text, extensions });
}

export function createEditor(parent: HTMLElement, text: string): EditorView {
  return new EditorView({ state: stateFor(text), parent });
}

/** Replaces the document with another file's text. The state is new, so undo cannot reach the previous file. */
export function showDocument(view: EditorView, text: string): void {
  view.setState(stateFor(text));
}
