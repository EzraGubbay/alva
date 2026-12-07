import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, type ViewUpdate } from '@codemirror/view';
import { tags } from '@lezer/highlight';

/** Called for every change to the editor: the app keeps each tab's state from here. */
export const editorEvents = { onUpdate: (_update: ViewUpdate) => {} };

const theme = EditorView.theme({
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { caretColor: 'var(--eg-text)' },
  // CodeMirror draws its own caret, black by default and invisible on the dark theme.
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--eg-text)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
    { background: 'var(--eg-accent-soft)' },
  '.cm-gutters': {
    background: 'var(--eg-surface-2)',
    color: 'var(--eg-muted)',
    border: 'none',
    borderRight: '1px solid var(--eg-rule-2)',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 14px' },
});

// The Raw view shows the file as it is: one size, nothing hidden. Colour is the only hint.
const rawColours = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--eg-accent-text)' },
  { tag: [tags.link, tags.url], color: 'var(--eg-accent-text)' },
  { tag: [tags.monospace, tags.quote], color: 'var(--eg-text-2)' },
  { tag: [tags.processingInstruction, tags.meta, tags.contentSeparator, tags.labelName], color: 'var(--eg-muted)' },
  { tag: tags.comment, color: 'var(--eg-muted)' },
]);

const extensions: Extension[] = [
  history(),
  markdown(),
  lineNumbers(),
  syntaxHighlighting(rawColours),
  EditorView.lineWrapping,
  // Hebrew lines read right to left while math and code stay left to right.
  EditorView.perLineTextDirection.of(true),
  keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
  EditorView.updateListener.of((update) => editorEvents.onUpdate(update)),
  theme,
];

/** A fresh editing state for one document: its own text, selection and undo history. */
export function createState(text: string): EditorState {
  return EditorState.create({ doc: text, extensions });
}

export function createEditor(parent: HTMLElement, text = ''): EditorView {
  return new EditorView({ state: createState(text), parent });
}

/** Replaces the document with another file's text. The state is new, so undo cannot reach the previous file. */
export function showDocument(view: EditorView, text: string): void {
  view.setState(createState(text));
}
