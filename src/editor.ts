import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { commonmarkLanguage, markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, type Extension, RangeSetBuilder } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, keymap, lineNumbers, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { GFM } from '@lezer/markdown';
import { languages } from '@codemirror/language-data';
import { editView, typing } from './edit/live';
import { setFocused } from './edit/reveal';
import { images } from './edit/widgets';
import { alvaMarkdown } from './edit/syntax';

/** The two views that are this editor: Edit renders as you type, Raw shows the file as it is. */
export type EditorMode = 'edit' | 'raw';

/** What the editor asks of the app. The app fills these in. */
export const editorEvents = {
  /** Called for every change to the editor: the app keeps each tab's state from here. */
  onUpdate: (_update: ViewUpdate) => {},
  onFollow: (_link: { href: string | null; wikilink: string | null }) => {},
  texNames: (): string[] => [],
  /** An image a document shows, as an address the page may load. */
  loadImage: (_src: string): Promise<string> => Promise.reject(new Error('no loader')),
};

/** Markdown as Quire reads it: CommonMark, GitHub's additions, math, ==highlight==, [[wiki links]] and front matter. */
export const language = markdown({ base: commonmarkLanguage, extensions: [GFM, alvaMarkdown], addKeymap: false, codeLanguages: languages });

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

// Code inside a block, in the colours the Reading view uses.
const codeColours = HighlightStyle.define([
  { tag: [tags.keyword, tags.typeName, tags.className, tags.standard(tags.name), tags.modifier, tags.operatorKeyword], color: 'var(--quire-term-theorem-ink)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--quire-term-example-ink)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--quire-term-claim-ink)' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.definition(tags.variableName), tags.attributeName, tags.tagName], color: 'var(--quire-term-definition-ink)' },
  { tag: tags.comment, color: 'var(--eg-muted)', fontStyle: 'italic' },
]);

images.load = (src) => editorEvents.loadImage(src);

const handlers = {
  follow: (link: { href: string | null; wikilink: string | null }) => editorEvents.onFollow(link),
  texNames: () => editorEvents.texNames(),
};

const modes: Record<EditorMode, Extension> = {
  edit: [editView(handlers), syntaxHighlighting(codeColours)],
  raw: [
    lineNumbers(),
    syntaxHighlighting(rawColours),
    EditorView.editorAttributes.of({ class: 'alva-raw' }),
    keymap.of([...markdownKeymap, indentWithTab]),
  ],
};
// A line with Hebrew or Arabic in it takes its direction from its first strong letter, as a paragraph does in Reading.
const RTL = /[\u0590-\u08ff\ufb1d-\ufdfd\ufe70-\ufefc]/;
const autoDirection = Decoration.line({ attributes: { dir: 'auto' } });
function directions(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      if (RTL.test(line.text)) builder.add(line.from, line.from, autoDirection);
      pos = line.to + 1;
    }
  }
  return builder.finish();
}
const lineDirection = ViewPlugin.fromClass(
  class {
    deco: DecorationSet;
    constructor(view: EditorView) {
      this.deco = directions(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) this.deco = directions(update.view);
    }
  },
  { decorations: (plugin) => plugin.deco },
);

// The view is a part of the state that can be swapped, so switching keeps the text, the caret and the undo history.
const mode = new Compartment();

const extensions = (initial: EditorMode): Extension[] => [
  history(),
  language,
  mode.of(modes[initial]),
  typing(handlers),
  search({ top: true }),
  EditorView.lineWrapping,
  // Hebrew lines read right to left while math and code stay left to right.
  EditorView.perLineTextDirection.of(true),
  lineDirection,
  keymap.of([...searchKeymap, ...defaultKeymap, ...historyKeymap]),
  EditorView.updateListener.of((update) => editorEvents.onUpdate(update)),
  theme,
];

/** A fresh editing state for one document: its own text, selection and undo history. */
export function createState(text: string, initial: EditorMode = 'edit'): EditorState {
  return EditorState.create({ doc: text, extensions: extensions(initial) });
}

export function createEditor(parent: HTMLElement, text = ''): EditorView {
  return new EditorView({ state: createState(text), parent });
}

export const modeOf = (state: EditorState): EditorMode => (mode.get(state) === modes.raw ? 'raw' : 'edit');

/** Switches the editor between Edit and Raw, keeping the line at the top of the window where it is. */
export function setEditorMode(view: EditorView, next: EditorMode): void {
  if (modeOf(view.state) !== next) {
    const top = view.lineBlockAtHeight(view.scrollDOM.scrollTop).from;
    view.dispatch({ effects: [mode.reconfigure(modes[next]), EditorView.scrollIntoView(top, { y: 'start' })] });
  }
  syncFocus(view);
}

/** Tells the Edit view whether the editor has the keyboard, after something other than a focus change. */
export function syncFocus(view: EditorView, focused = view.hasFocus): void {
  if (modeOf(view.state) === 'edit') view.dispatch({ effects: setFocused.of(focused) });
}

/** Replaces the document with another file's text. The state is new, so undo cannot reach the previous file. */
export function showDocument(view: EditorView, text: string): void {
  view.setState(createState(text));
}
