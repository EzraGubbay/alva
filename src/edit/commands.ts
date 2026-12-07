// What the Format menu and its shortcuts do to the text.
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState, type Line } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { TERM_KINDS, type TermKind, termMarkdown } from '../render/term-labels';
import { linePrefix } from './prefix';

const FORMAT = 'input.format';

/**
 * Wraps each selection in markers, or takes them off when they are already there. Without a selection the markers
 * go in and the caret sits between them. `block` puts the content on its own line between the markers.
 */
export function wrap(view: EditorView, before: string, after: string, block = false): void {
  const { state } = view;
  view.dispatch(
    state.changeByRange((range) => {
      const inner = state.sliceDoc(range.from, range.to);
      const outerFrom = range.from - before.length;
      const outerTo = range.to + after.length;
      const wrapped =
        !block &&
        !range.empty &&
        state.sliceDoc(outerFrom, range.from) === before &&
        state.sliceDoc(range.to, outerTo) === after &&
        // `*x*` inside `**x**` is not italic text to undo.
        (before !== '*' || state.sliceDoc(outerFrom - 1, outerFrom) !== '*' || state.sliceDoc(outerFrom - 2, outerFrom) === '**');
      if (wrapped) {
        return {
          changes: [{ from: outerFrom, to: range.from }, { from: range.to, to: outerTo }],
          range: EditorSelection.range(outerFrom, outerFrom + inner.length),
        };
      }
      const insert = block ? `${before}\n${inner}\n${after}` : `${before}${inner}${after}`;
      const start = range.from + before.length + (block ? 1 : 0);
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.range(start, start + inner.length),
      };
    }),
    { userEvent: FORMAT, scrollIntoView: true },
  );
}

function link(view: EditorView): void {
  const { state } = view;
  view.dispatch(
    state.changeByRange((range) => {
      const inner = state.sliceDoc(range.from, range.to);
      // With text selected the caret goes to the address; without, to the text.
      const caret = range.empty ? range.from + 1 : range.from + inner.length + 3;
      return { changes: { from: range.from, to: range.to, insert: `[${inner}]()` }, range: EditorSelection.cursor(caret) };
    }),
    { userEvent: FORMAT, scrollIntoView: true },
  );
}

function selectedLines(state: EditorState): Line[] {
  const lines = new Map<number, Line>();
  for (const range of state.selection.ranges) {
    const last = state.doc.lineAt(range.to).number;
    for (let n = state.doc.lineAt(range.from).number; n <= last; n++) lines.set(n, state.doc.line(n));
  }
  return [...lines.values()];
}

/** Rewrites the start of every selected line. `edit` gets the line's text after its quote marks and indentation. */
function editLines(view: EditorView, edit: (text: string, index: number, all: string[]) => string): void {
  const { state } = view;
  const tree = syntaxTree(state);
  const lines = selectedLines(state).map((line) => {
    const prefix = linePrefix(state, line, tree);
    // Work on what follows the quote marks, so a list or heading inside a quote stays in it.
    const from = prefix.marker ? prefix.marker.from : prefix.end;
    return { from, to: line.to, text: state.sliceDoc(from, line.to) };
  });
  const texts = lines.map((line) => line.text);
  const changes = lines.map((line, index) => {
    const next = edit(line.text, index, texts);
    // Only the start of the line is replaced, so a caret further along stays where it is.
    let same = 0;
    while (same < Math.min(next.length, line.text.length) && next.at(-1 - same) === line.text.at(-1 - same)) same++;
    return { from: line.from, to: line.to - same, insert: next.slice(0, next.length - same) };
  });
  view.dispatch({ changes, userEvent: FORMAT, scrollIntoView: true });
}

const HEADING = /^#{1,6}(?:[ \t]+|$)/;
const LIST = /^(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/;

const levelOf = (text: string) => /^(#{1,6})(?:[ \t]|$)/.exec(text)?.[1]?.length ?? 0;
const withLevel = (text: string, level: number) => `${level > 0 ? `${'#'.repeat(level)} ` : ''}${text.replace(HEADING, '')}`;

function heading(view: EditorView, level: (current: number) => number): void {
  editLines(view, (text) => withLevel(text.replace(LIST, ''), level(levelOf(text))));
}

function list(view: EditorView, kind: 'bullet' | 'numbered' | 'task'): void {
  const is = (text: string) =>
    kind === 'task' ? /^[-+*][ \t]+\[[ xX]\][ \t]/.test(text) : kind === 'bullet' ? /^[-+*][ \t]+(?!\[[ xX]\][ \t])/.test(text) : /^\d{1,9}[.)][ \t]/.test(text);
  editLines(view, (text, index, all) => {
    const bare = text.replace(LIST, '').replace(HEADING, '');
    // The same kind again turns the lines back into plain text.
    if (all.every(is)) return bare;
    return `${kind === 'numbered' ? `${index + 1}.` : kind === 'task' ? '- [ ]' : '-'} ${bare}`;
  });
}

function quote(view: EditorView): void {
  const { state } = view;
  const lines = selectedLines(state);
  const quoted = lines.every((line) => /^\s{0,3}>/.test(line.text));
  view.dispatch({
    changes: lines.map((line) =>
      quoted
        ? { from: line.from, to: line.from + (/^\s{0,3}> ?/.exec(line.text)?.[0].length ?? 0) }
        : { from: line.from, insert: '> ' },
    ),
    userEvent: FORMAT,
    scrollIntoView: true,
  });
}

/** Puts a block on lines of its own at the caret, with the caret `caret` characters into it. */
function insertBlock(view: EditorView, block: string, caret: number): void {
  const { state } = view;
  const range = state.selection.main;
  const line = state.doc.lineAt(range.from);
  const above = line.number > 1 ? state.doc.line(line.number - 1).text.trim() : '';
  // A block needs an empty line above it: `---` right under a paragraph would turn that paragraph into a heading.
  const lead = state.sliceDoc(line.from, range.from).trim() !== '' ? '\n\n' : above !== '' ? '\n' : '';
  const after = state.doc.lineAt(range.to);
  const tail = state.sliceDoc(range.to, after.to).trim() === '' ? '' : '\n\n';
  const insert = `${lead}${block}${tail}`;
  view.dispatch({
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: range.from + lead.length + caret },
    userEvent: FORMAT,
    scrollIntoView: true,
  });
}

function codeBlock(view: EditorView): void {
  const { state } = view;
  const range = state.selection.main;
  const inner = state.sliceDoc(range.from, range.to);
  insertBlock(view, `\`\`\`\n${inner}\n\`\`\``, range.empty ? 3 : 4 + inner.length);
}

/** Puts a term label at the caret: on the current line when it is blank, otherwise on a new line below. */
function label(view: EditorView, kind: TermKind): void {
  const { from, to } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const prefix = line.text.trim() === '' || from === line.from ? '' : '\n';
  const text = `${prefix}${termMarkdown(kind)}`;
  view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: FORMAT, scrollIntoView: true });
}

const TABLE = '| Column 1 | Column 2 |\n| --- | --- |\n|  |  |';

/** Runs the Format command with this menu id. Resolves false when there is none. */
export function format(view: EditorView, id: string): boolean {
  const level = /^fmt-h([1-6])$/.exec(id)?.[1];
  const kind = TERM_KINDS.find((name) => id === `label-${name}`);
  if (level) heading(view, () => Number(level));
  else if (kind) label(view, kind);
  else if (id === 'fmt-bold') wrap(view, '**', '**');
  else if (id === 'fmt-italic') wrap(view, '*', '*');
  else if (id === 'fmt-strike') wrap(view, '~~', '~~');
  else if (id === 'fmt-highlight') wrap(view, '==', '==');
  else if (id === 'fmt-code') wrap(view, '`', '`');
  else if (id === 'fmt-math') wrap(view, '$', '$');
  else if (id === 'fmt-math-block') wrap(view, '$$', '$$', true);
  else if (id === 'fmt-math-line') wrap(view, '$$', '$$');
  else if (id === 'fmt-link') link(view);
  else if (id === 'fmt-paragraph') heading(view, () => 0);
  // Up is towards the bigger heading. Plain text sits below the smallest one.
  else if (id === 'fmt-heading-up') heading(view, (now) => (now === 0 ? 6 : Math.max(1, now - 1)));
  else if (id === 'fmt-heading-down') heading(view, (now) => (now === 0 ? 0 : now === 6 ? 0 : now + 1));
  else if (id === 'fmt-quote') quote(view);
  else if (id === 'fmt-bullet') list(view, 'bullet');
  else if (id === 'fmt-numbered') list(view, 'numbered');
  else if (id === 'fmt-task') list(view, 'task');
  else if (id === 'fmt-code-block') codeBlock(view);
  else if (id === 'fmt-table') insertBlock(view, TABLE, 2);
  else if (id === 'fmt-rule') insertBlock(view, '---\n', 4);
  else return false;
  view.focus();
  return true;
}
