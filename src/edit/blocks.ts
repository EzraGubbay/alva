// Blocks the Edit view shows as their result while the caret is elsewhere: display math, Mermaid diagrams,
// algorithms and HTML. They come from a state field, because they stand in for whole lines.
import { syntaxTree } from '@codemirror/language';
import { type EditorState, type Range, RangeSet, type RangeValue, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { typeset } from '../math';
import { drawDiagrams } from '../mermaid';
import { sanitize } from '../render/sanitize';
import { linePrefix } from './prefix';
import { TableWidget } from './table-widget';
import { refresh, revealed } from './reveal';
import { afterPaint, showFormula } from './widgets';

export type BlockKind = 'math' | 'mermaid' | 'algorithm' | 'html';

// What was drawn before, by kind, theme and source: scrolling a block back into view costs nothing.
const drawn = new Map<string, string>();
const remember = (key: string, html: string) => {
  if (drawn.size > 200) drawn.delete(drawn.keys().next().value as string);
  drawn.set(key, html);
};
let generation = 0;

/** Forgets what was drawn: the theme or the macros changed. */
export function forgetBlocks(): void {
  drawn.clear();
  generation++;
}

async function fill(el: HTMLElement, kind: BlockKind, source: string, done: () => void): Promise<void> {
  if (kind === 'math') return showFormula(el, source, true, done);
  if (kind === 'html') {
    el.innerHTML = sanitize(source);
    // HTML with nothing to see (an anchor, a comment, a script) would vanish: it shows as its source instead.
    if (el.textContent?.trim() === '' && !el.querySelector('img, svg, video, audio, hr, table, input')) {
      el.textContent = source;
      el.classList.add('cm-src');
    }
    return;
  }
  const key = `${kind}:${document.documentElement.dataset.theme}:${source}`;
  const known = drawn.get(key);
  if (known !== undefined) {
    el.innerHTML = known;
    return;
  }
  const asked = generation;
  el.textContent = source;
  await afterPaint();
  if (kind === 'mermaid') {
    const pre = document.createElement('pre');
    pre.className = 'mermaid';
    pre.textContent = source;
    el.replaceChildren(pre);
    await drawDiagrams(el, () => asked === generation);
  } else {
    // Quire's own renderer draws algorithms, so they look the same as in the Reading view.
    const { renderDocument } = await import('../render/document');
    const rendered = await renderDocument(`\`\`\`algorithm\n${source}\n\`\`\``);
    el.innerHTML = sanitize(rendered.html);
    // Math inside an algorithm stays as TeX in the markup, so the document's own math flag misses it.
    if (rendered.hasMath || /\$|\\\(/.test(source)) await typeset(el, () => asked === generation);
  }
  if (asked === generation) remember(key, el.innerHTML);
  done();
}

class BlockWidget extends WidgetType {
  readonly generation = generation;
  constructor(
    readonly kind: BlockKind,
    readonly source: string,
    /** Shown under the source while it is being edited. */
    readonly preview: boolean,
    readonly inline: boolean,
  ) {
    super();
  }
  override eq(other: BlockWidget) {
    return (
      other.kind === this.kind &&
      other.source === this.source &&
      other.preview === this.preview &&
      other.inline === this.inline &&
      other.generation === this.generation
    );
  }
  toDOM(view: EditorView) {
    const el: HTMLElement = document.createElement(this.inline ? 'span' : 'div');
    el.className = `cm-block cm-block-${this.kind} reading-body${this.preview ? ' cm-block-preview' : ''}`;
    void fill(el, this.kind, this.source, () => view.requestMeasure()).catch(() => {});
    if (!this.preview) {
      // A click opens the block for editing.
      el.addEventListener('mousedown', (event) => {
        if (event.button !== 0 || (event.target as Element).closest('a')) return;
        event.preventDefault();
        view.dispatch({ selection: { anchor: view.posAtDOM(el) }, userEvent: 'select.pointer' });
        view.focus();
      });
    }
    return el;
  }
  override ignoreEvent() {
    return true;
  }
}

function kindOf(state: EditorState, node: SyntaxNode): BlockKind | null {
  if (node.name === 'MathBlock') return node.getChildren('MathMark').length === 2 ? 'math' : null;
  if (node.name === 'HTMLBlock') return 'html';
  if (node.name !== 'FencedCode' || node.getChildren('CodeMark').length !== 2) return null;
  const info = node.getChild('CodeInfo');
  const language = info ? state.sliceDoc(info.from, info.to).trim().split(/\s+/)[0]?.toLowerCase() : '';
  return language === 'mermaid' || language === 'algorithm' ? language : null;
}

/** A block's text without the quote marks and indentation in front of its lines, and without its fences. */
function sourceOf(state: EditorState, node: SyntaxNode, kind: BlockKind): string {
  const lines: string[] = [];
  const last = state.doc.lineAt(node.to).number;
  for (let n = state.doc.lineAt(node.from).number; n <= last; n++) {
    const line = state.doc.line(n);
    const from = line.from <= node.from ? node.from : linePrefix(state, line).end;
    lines.push(state.sliceDoc(Math.min(from, line.to), Math.min(line.to, node.to)));
  }
  return (kind === 'html' ? lines : lines.slice(1, -1)).join('\n');
}

const CONTAINERS = new Set(['Document', 'Blockquote', 'BulletList', 'OrderedList', 'ListItem']);

interface Blocks {
  deco: DecorationSet;
  /** The blocks showing their result: the caret steps over each as one thing. */
  atomic: RangeSet<RangeValue>;
  /** The blocks the selection is in, as text: while it stays the same, moving the caret changes nothing here. */
  open: string;
}

const OPENABLE = new Set(['MathBlock', 'FencedCode', 'HTMLBlock']);

function openKey(state: EditorState): string {
  const tree = syntaxTree(state);
  const found = new Set<number>();
  for (const end of revealed(state)) {
    for (const side of [-1, 1] as const) {
      for (let node: SyntaxNode | null = tree.resolveInner(end, side); node; node = node.parent) {
        if (OPENABLE.has(node.name)) found.add(node.from);
      }
    }
  }
  return [...found].sort((a, b) => a - b).join(',');
}

function compute(state: EditorState): Blocks {
  const out: Range<Decoration>[] = [];
  const ends = revealed(state);
  syntaxTree(state).iterate({
    enter(ref) {
      if (CONTAINERS.has(ref.name)) return true;
      if (ref.name === 'Table') {
        // A table never shows its pipes. One inside a quote or a list is left as source.
        const lines = state.doc.lineAt(ref.from).from === ref.from && state.doc.lineAt(ref.to).to === ref.to;
        if (lines) out.push(Decoration.replace({ widget: new TableWidget(state.sliceDoc(ref.from, ref.to)), block: true }).range(ref.from, ref.to));
        return false;
      }
      const kind = kindOf(state, ref.node);
      if (!kind) return false;
      const { from, to } = ref;
      const source = sourceOf(state, ref.node, kind);
      if (source.trim() === '') return false;
      const whole = state.doc.lineAt(from).from === from && state.doc.lineAt(to).to === to;
      if (!ends.some((end) => end >= from && end <= to)) {
        const widget = new BlockWidget(kind, source, false, !whole);
        out.push(Decoration.replace({ widget, block: whole }).range(from, to));
      } else if (kind === 'math' || kind === 'mermaid') {
        const widget = new BlockWidget(kind, source, true, !whole);
        out.push(Decoration.widget({ widget, block: whole, side: 1 }).range(to));
      }
      return false;
    },
  });
  const deco = Decoration.set(out, true);
  const atomic: Range<RangeValue>[] = [];
  for (const cursor = deco.iter(); cursor.value; cursor.next()) {
    if (cursor.to > cursor.from) atomic.push(cursor.value.range(cursor.from, cursor.to));
  }
  return { deco, atomic: RangeSet.of(atomic), open: openKey(state) };
}

export const blockField = StateField.define<Blocks>({
  create: compute,
  update(value, tr) {
    // Nothing may move under an input method while it is composing a character.
    if (tr.isUserEvent('input.type.compose')) {
      return { deco: value.deco.map(tr.changes), atomic: value.atomic.map(tr.changes), open: value.open };
    }
    const again =
      tr.docChanged ||
      syntaxTree(tr.startState) !== syntaxTree(tr.state) ||
      tr.effects.some((effect) => effect.is(refresh)) ||
      // A caret that moves without entering or leaving a block changes nothing.
      (revealed(tr.startState) !== revealed(tr.state) && openKey(tr.state) !== value.open);
    return again ? compute(tr.state) : value;
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.deco),
    EditorView.atomicRanges.of((view) => view.state.field(field, false)?.atomic ?? RangeSet.empty),
  ],
});

/** Whether the line starting at `pos` is inside a block that is showing its result. */
export function isReplaced(deco: DecorationSet, pos: number): boolean {
  let found = false;
  deco.between(pos, pos, (from, to) => {
    if (to > from && from <= pos) found = true;
  });
  return found;
}
