// The Edit view: the decorations from decorate.ts kept up to date, and the typing behaviour that goes with them.
import { autocompletion, closeBrackets, closeBracketsKeymap, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { indentLess, insertTab } from '@codemirror/commands';
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type Extension, Prec, StateEffect, StateField } from '@codemirror/state';
import { type DecorationSet, EditorView, keymap, showTooltip, type Tooltip, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { wrap } from './commands';
import { buildDecorations } from './decorate';
import { linePrefix } from './prefix';
import { showFormula } from './widgets';

/** Whether the editor has the keyboard. Without it, nothing shows as source. */
export const setFocused = StateEffect.define<boolean>();
const setDragging = StateEffect.define<boolean>();
/** Asks for the decorations to be built again although the text did not change. */
export const refresh = StateEffect.define<null>();

interface Reveal {
  focused: boolean;
  /** The user has clicked or typed in this document: until then a file shows fully rendered. */
  touched: boolean;
  dragging: boolean;
  /** The selection ends that show source. They hold still while the mouse is dragging. */
  ends: readonly number[];
}

const selectionEnds = (state: EditorState) => state.selection.ranges.flatMap((range) => (range.empty ? [range.head] : [range.anchor, range.head]));

const reveal = StateField.define<Reveal>({
  create: () => ({ focused: false, touched: false, dragging: false, ends: [] }),
  update(value, tr) {
    let { focused, touched, dragging } = value;
    let released = false;
    for (const effect of tr.effects) {
      if (effect.is(setFocused)) focused = effect.value;
      if (effect.is(setDragging)) {
        released = dragging && !effect.value;
        dragging = effect.value;
      }
    }
    if ((tr.docChanged || tr.selection) && tr.isUserEvent('select')) touched = true;
    if (tr.docChanged && (tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('move'))) touched = true;
    let ends = value.ends;
    if (dragging && !released) {
      if (tr.docChanged) ends = ends.map((end) => tr.changes.mapPos(end));
    } else if (tr.docChanged || tr.selection || released || ends.length === 0) {
      const next = selectionEnds(tr.state);
      if (next.length !== ends.length || next.some((end, index) => end !== ends[index])) ends = next;
    }
    if (focused === value.focused && touched === value.touched && dragging === value.dragging && ends === value.ends) return value;
    return { focused, touched, dragging, ends };
  },
});

const NOTHING: readonly number[] = [];
const revealed = (state: EditorState): readonly number[] => {
  const value = state.field(reveal);
  return value.focused && value.touched ? value.ends : NOTHING;
};

export interface EditHandlers {
  /** A link was ⌘-clicked. */
  follow(link: { href: string | null; wikilink: string | null }): void;
  /** The names offered after a backslash, without the backslash. */
  texNames(): string[];
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const tree = ensureSyntaxTree(state, view.viewport.to, 30) ?? syntaxTree(state);
  return buildDecorations(state, tree, view.visibleRanges, revealed(state));
}

function linkAt(state: EditorState, pos: number): { href: string | null; wikilink: string | null } | null {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 0); node; node = node.parent) {
    if (node.name === 'WikiLink') {
      const name = /^\[\[([^\]|]+)/.exec(state.sliceDoc(node.from, node.to))?.[1]?.trim();
      return name ? { href: null, wikilink: name } : null;
    }
    if (node.name === 'Link') {
      const url = node.getChild('URL');
      return url ? { href: state.sliceDoc(url.from, url.to).replace(/^<|>$/g, ''), wikilink: null } : null;
    }
    if (node.name === 'URL' || node.name === 'Autolink') {
      return { href: state.sliceDoc(node.from, node.to).replace(/^<|>$/g, ''), wikilink: null };
    }
  }
  return null;
}

const live = (handlers: EditHandlers) =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(update: ViewUpdate) {
        // Nothing may move under an input method while it is composing a character.
        if (update.view.composing) {
          this.decorations = this.decorations.map(update.changes);
          return;
        }
        const again =
          update.docChanged ||
          update.viewportChanged ||
          syntaxTree(update.startState) !== syntaxTree(update.state) ||
          revealed(update.startState) !== revealed(update.state) ||
          update.transactions.some((tr) => tr.effects.some((effect) => effect.is(refresh)));
        if (again) this.decorations = build(update.view);
      }
    },
    {
      decorations: (plugin) => plugin.decorations,
      eventHandlers: {
        mousedown(event, view) {
          if (event.button !== 0) return false;
          if (event.metaKey) {
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
            const link = pos === null ? null : linkAt(view.state, pos);
            if (link) {
              event.preventDefault();
              handlers.follow(link);
              return true;
            }
          }
          // While the button is down nothing changes shape; the new selection takes effect on release.
          view.dispatch({ effects: setDragging.of(true) });
          window.addEventListener('mouseup', () => view.dispatch({ effects: setDragging.of(false) }), { once: true });
          return false;
        },
        compositionend(_event, view) {
          setTimeout(() => view.dispatch({ effects: refresh.of(null) }));
        },
      },
    },
  );

/** Keeps the caret out of a line's structure: before a bullet or inside hidden indentation is no place to type. */
const outOfPrefix = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection && !tr.docChanged) return tr;
  const selection = tr.newSelection;
  if (!selection.ranges.some((range) => range.empty)) return tr;
  let state: EditorState | null = null;
  let moved = false;
  const ranges = selection.ranges.map((range) => {
    if (!range.empty) return range;
    const line = tr.newDoc.lineAt(range.head);
    if (!/^[ \t]*(?:[>\-+*]|\d|[ \t])/.test(line.text)) return range;
    state ??= tr.state;
    const end = linePrefix(state, line).end;
    if (range.head >= end) return range;
    moved = true;
    return EditorSelection.cursor(end);
  });
  return moved ? [tr, { selection: EditorSelection.create(ranges, selection.mainIndex), sequential: true }] : tr;
});

/** The caret, when it is alone and sits right where a line's text starts after some structure. */
function atTextStart(state: EditorState) {
  const range = state.selection.main;
  if (!range.empty || state.selection.ranges.length > 1) return null;
  const line = state.doc.lineAt(range.head);
  const prefix = linePrefix(state, line);
  return prefix.end === range.head && prefix.end > line.from ? { line, prefix } : null;
}

function parentMark(state: EditorState, mark: number): SyntaxNode | null {
  const item = syntaxTree(state).resolveInner(mark, 1).parent;
  const outer = item?.parent?.parent;
  return outer?.name === 'ListItem' ? outer.firstChild : null;
}

/** Backspace where a line's text starts takes away one level of structure, never a character of it. */
export function removeLevel(view: EditorView): boolean {
  const { state } = view;
  const here = atTextStart(state);
  if (!here) return false;
  const { line, prefix } = here;
  let from = line.from;
  let to = prefix.end;
  if (prefix.last === 'list' && prefix.marker) {
    const outer = parentMark(state, prefix.marker.from);
    const indent = prefix.hidden.at(-1);
    if (outer && indent && indent.to === prefix.marker.from) {
      // A nested item moves out one level.
      const column = (pos: number) => pos - state.doc.lineAt(pos).from;
      const by = Math.min(indent.to - indent.from, Math.max(1, column(prefix.marker.from) - column(outer.from)));
      from = indent.to - by;
      to = indent.to;
    } else {
      from = prefix.marker.from;
    }
  } else if (prefix.last === 'quote') {
    from = prefix.hidden.at(-1)?.from ?? line.from;
  } else if (line.number > 1) {
    // Hidden indentation: the line joins the one above.
    from = line.from - 1;
  }
  view.dispatch({ changes: { from, to }, userEvent: 'delete.backward', scrollIntoView: true });
  return true;
}

/** Enter continues a list or a quote. On an item with nothing in it, it ends the item instead. */
export function enter(view: EditorView): boolean {
  const here = atTextStart(view.state);
  if (here && here.prefix.end === here.line.to && here.prefix.last !== 'indent') return removeLevel(view);
  return insertNewlineContinueMarkup(view);
}

function stepOverPrefix(view: EditorView): boolean {
  const here = atTextStart(view.state);
  if (!here || here.line.number === 1) return false;
  view.dispatch({ selection: { anchor: here.line.from - 1 }, userEvent: 'select', scrollIntoView: true });
  return true;
}

export function indentItems(view: EditorView, inwards: boolean): boolean {
  const { state } = view;
  const changes: { from: number; to?: number; insert?: string }[] = [];
  let found = false;
  const seen = new Set<number>();
  for (const range of state.selection.ranges) {
    const last = state.doc.lineAt(range.to).number;
    for (let n = state.doc.lineAt(range.from).number; n <= last; n++) {
      if (seen.has(n)) continue;
      seen.add(n);
      const prefix = linePrefix(state, state.doc.line(n));
      if (!prefix.marker) continue;
      found = true;
      if (inwards) {
        changes.push({ from: prefix.marker.from, insert: ' '.repeat(prefix.marker.to - prefix.marker.from) });
      } else {
        const outer = parentMark(state, prefix.marker.from);
        const indent = prefix.hidden.at(-1);
        if (!outer || !indent || indent.to !== prefix.marker.from) continue;
        const column = (pos: number) => pos - state.doc.lineAt(pos).from;
        const by = Math.min(indent.to - indent.from, Math.max(1, column(prefix.marker.from) - column(outer.from)));
        changes.push({ from: indent.to - by, to: indent.to });
      }
    }
  }
  if (!found) return false;
  if (changes.length > 0) view.dispatch({ changes, userEvent: inwards ? 'input.indent' : 'delete.dedent' });
  return true;
}

/** A `*` typed at the start of a line closes itself; when a space follows it was a bullet, and the pair goes. */
const bulletStar = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== ' ' || from !== to) return false;
  const line = view.state.doc.lineAt(from);
  if (!/^[ \t]*[*_]$/.test(view.state.sliceDoc(line.from, from))) return false;
  const next = view.state.sliceDoc(from, from + 1);
  if (next !== view.state.sliceDoc(from - 1, from)) return false;
  view.dispatch({ changes: { from, to: from + 1, insert: ' ' }, selection: { anchor: from + 1 }, userEvent: 'input.type' });
  return true;
});

const mathPanel = StateField.define<{ from: number; tooltip: Tooltip } | null>({
  create: () => null,
  update(value, tr) {
    const state = tr.state;
    const ends = revealed(state);
    const head = state.selection.main.head;
    if (ends.length === 0 || !ends.includes(head)) return null;
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(head, -1);
    for (; node && node.name !== 'InlineMath' && node.name !== 'InlineDisplayMath'; node = node.parent);
    if (!node) {
      node = syntaxTree(state).resolveInner(head, 1);
      for (; node && node.name !== 'InlineMath' && node.name !== 'InlineDisplayMath'; node = node.parent);
    }
    if (!node) return null;
    const from = node.from;
    // The same panel stays up while the formula is being typed; it reads the formula again on every change.
    if (value?.from === from) return value;
    const read = (current: EditorState) => {
      let found: SyntaxNode | null = syntaxTree(current).resolveInner(current.selection.main.head, -1);
      for (; found && found.name !== 'InlineMath' && found.name !== 'InlineDisplayMath'; found = found.parent);
      found ??= syntaxTree(current).resolveInner(from, 1);
      if (found.name !== 'InlineMath' && found.name !== 'InlineDisplayMath') return null;
      const source = current.sliceDoc(found.from, found.to);
      const tex = source.replace(/^(?:\$\$?|\\[([])/, '').replace(/(?:\$\$?|\\[)\]])$/, '').trim();
      return { tex, display: found.name === 'InlineDisplayMath' };
    };
    const tooltip: Tooltip = {
      pos: from,
      above: false,
      create(view) {
        const dom = document.createElement('div');
        dom.className = 'cm-math-panel';
        const show = (current: EditorState) => {
          const formula = read(current);
          if (formula?.tex) showFormula(dom, formula.tex, formula.display);
        };
        show(view.state);
        return { dom, update: (update) => (update.docChanged ? show(update.state) : undefined) };
      },
    };
    return { from, tooltip };
  },
  provide: (field) => showTooltip.from(field, (value) => value?.tooltip ?? null),
});

function completions(handlers: EditHandlers) {
  return (context: CompletionContext): CompletionResult | null => {
    const macro = context.matchBefore(/\\([A-Za-z]*)$/);
    if (!macro || (macro.text.length < 2 && !context.explicit)) return null;
    const typed = macro.text.slice(1).toLowerCase();
    return {
      from: macro.from + 1,
      options: handlers
        .texNames()
        .filter((name) => name.toLowerCase().startsWith(typed))
        .slice(0, 30)
        .map((name) => ({ label: name, type: 'keyword' })),
      validFor: /^[A-Za-z]*$/,
    };
  };
}

/** What both editing views share when it comes to typing: pairs that close themselves, and TeX names. */
export function typing(handlers: EditHandlers): Extension {
  return [
    closeBrackets(),
    EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{', '"', "'", '`', '*', '_', '$'] } }]),
    autocompletion({ override: [completions(handlers)] }),
    bulletStar,
    Prec.high(
      keymap.of([
        ...closeBracketsKeymap,
        // ⌘E is the menu's; ⌘M is the second name for the same thing.
        { key: 'Mod-m', run: (view) => (wrap(view, '$', '$'), true) },
        { key: 'Mod-Shift-m', run: (view) => (wrap(view, '$$', '$$'), true) },
      ]),
    ),
  ];
}

/** Everything that makes the editor the Edit view. */
export function editView(handlers: EditHandlers): Extension {
  return [
    reveal,
    live(handlers),
    mathPanel,
    outOfPrefix,
    EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing)),
    EditorView.editorAttributes.of({ class: 'alva-edit' }),
    Prec.highest(
      keymap.of([
        { key: 'Backspace', run: removeLevel },
        { key: 'ArrowLeft', run: stepOverPrefix },
        { key: 'Enter', run: enter },
        { key: 'Tab', run: (view) => indentItems(view, true) || insertTab(view), shift: (view) => indentItems(view, false) || indentLess(view) },
      ]),
    ),
  ];
}

