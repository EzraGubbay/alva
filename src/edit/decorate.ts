// Render-as-you-type: which source characters the Edit view hides, and how it styles what is left.
//
// The basic rule: an element's markers show while either end of the selection is inside the element or touching
// its edge. Everything else shows only its result.
import type { EditorState, Range } from '@codemirror/state';
import { Decoration, type DecorationSet } from '@codemirror/view';
import type { SyntaxNode, Tree } from '@lezer/common';
import { termKindOf } from '../render/term-labels';
import { linePrefix, type Span } from './prefix';
import { BulletWidget, CheckboxWidget, MathWidget, RuleWidget, TextWidget } from './widgets';

const hide = Decoration.replace({});
const grey = Decoration.mark({ class: 'cm-mark' });
const styles = new Map<string, Decoration>();
const style = (name: string) => {
  let found = styles.get(name);
  if (!found) styles.set(name, (found = Decoration.mark({ class: name })));
  return found;
};

/** Inline elements that are some text between markers: the element's class and the name of its marker nodes. */
const WRAPPED: Record<string, [string, string]> = {
  Emphasis: ['cm-em', 'EmphasisMark'],
  StrongEmphasis: ['cm-strong', 'EmphasisMark'],
  Strikethrough: ['cm-strike', 'StrikethroughMark'],
  Highlight: ['cm-highlight', 'HighlightMark'],
  InlineCode: ['cm-code', 'CodeMark'],
  WikiLink: ['cm-wikilink', 'WikiLinkMark'],
};

/** Blocks the Edit view shows as plain source for now. */
const SOURCE_BLOCKS = new Set(['FencedCode', 'CodeBlock', 'MathBlock', 'FrontMatter', 'HTMLBlock', 'CommentBlock', 'Table', 'LinkReference']);

/** HTML tags with a visible effect on the text between them. */
const HTML_STYLE: Record<string, string> = {
  b: 'cm-strong', strong: 'cm-strong', i: 'cm-em', em: 'cm-em', u: 'cm-u', s: 'cm-strike', del: 'cm-strike',
  strike: 'cm-strike', mark: 'cm-highlight', code: 'cm-code', kbd: 'cm-code', sub: 'cm-sub', sup: 'cm-sup',
  small: 'cm-small', span: '', font: '', ins: 'cm-u',
};

let decoder: HTMLTextAreaElement | null = null;
/** The character an HTML entity stands for. */
function decodeEntity(source: string): string {
  decoder ??= document.createElement('textarea');
  decoder.innerHTML = source;
  return decoder.value;
}

function children(node: SyntaxNode, name: string): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) if (child.name === name) out.push(child);
  return out;
}

/**
 * The decorations for the lines in `ranges`. `ends` are the ends of the selection that reveal source; it is empty
 * while the editor has no focus.
 */
export function buildDecorations(state: EditorState, tree: Tree, ranges: readonly Span[], ends: readonly number[]): DecorationSet {
  const out: Range<Decoration>[] = [];
  const doc = state.doc;
  const touches = (from: number, to: number) => ends.some((end) => end >= from && end <= to);
  const text = (from: number, to: number) => doc.sliceString(from, to);
  const lineClasses = new Map<number, string[]>();
  const classLine = (pos: number, name: string) => {
    const from = doc.lineAt(pos).from;
    const list = lineClasses.get(from);
    if (list) list.push(name);
    else lineClasses.set(from, [name]);
  };
  const add = (deco: Decoration, from: number, to: number) => {
    if (to > from) out.push(deco.range(from, to));
  };
  /** Markers: grey while shown, gone otherwise. */
  const marker = (shown: boolean, from: number, to: number) => add(shown ? grey : hide, from, to);
  const closers = new Set<number>();

  for (const range of ranges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter(ref) {
        const { name, from, to } = ref;
        const heading = /^(ATX|Setext)Heading(\d)$/.exec(name);
        if (heading) {
          const node = ref.node;
          for (let pos = from; pos <= to; pos = doc.lineAt(pos).to + 1) classLine(pos, `cm-h cm-h${heading[2]}`);
          const marks = children(node, 'HeaderMark');
          if (heading[1] === 'Setext') {
            for (const mark of marks) add(grey, mark.from, mark.to);
            return;
          }
          for (const mark of marks) {
            // The `#`s show only while the caret touches them, not when it is elsewhere in the heading.
            const shown = touches(mark.from, mark.to);
            if (mark.from === from) {
              let end = mark.to;
              while (end < to && /[ \t]/.test(text(end, end + 1))) end++;
              marker(shown, mark.from, shown ? mark.to : end);
            } else {
              let start = mark.from;
              while (start > from && /[ \t]/.test(text(start - 1, start))) start--;
              marker(shown, shown ? mark.from : start, mark.to);
            }
          }
          return;
        }
        if (SOURCE_BLOCKS.has(name)) {
          const last = Math.min(to, range.to);
          for (let pos = Math.max(from, range.from); pos <= last; pos = doc.lineAt(pos).to + 1) classLine(pos, 'cm-src');
          return false;
        }
        if (name === 'HorizontalRule') {
          if (touches(from, to)) add(grey, from, to);
          else out.push(Decoration.replace({ widget: new RuleWidget() }).range(from, to));
          return false;
        }
        const wrapped = WRAPPED[name];
        if (wrapped) {
          const shown = touches(from, to);
          add(style(wrapped[0]), from, to);
          if (name === 'StrongEmphasis') {
            // Quire's term labels: bold text such as "Theorem:" gets its kind's tint.
            const kind = termKindOf(text(from, to).replace(/^(\*\*|__)|(\*\*|__)$/g, ''));
            if (kind) add(Decoration.mark({ class: 'cm-term', attributes: { style: `--quire-term-bg:var(--quire-term-${kind})` } }), from, to);
          }
          for (const mark of children(ref.node, wrapped[1])) marker(shown, mark.from, mark.to);
          return name !== 'InlineCode' && name !== 'WikiLink';
        }
        if (name === 'InlineMath' || name === 'InlineDisplayMath') {
          const marks = children(ref.node, 'MathMark');
          const [open, close] = [marks[0], marks[marks.length - 1]];
          if (!open || !close) return false;
          const tex = text(open.to, close.from);
          // A formula that runs over a line break cannot be replaced in a line, so it stays as source.
          if (touches(from, to) || tex.includes('\n')) {
            add(style('cm-math-source'), from, to);
            add(grey, open.from, open.to);
            add(grey, close.from, close.to);
          } else {
            out.push(Decoration.replace({ widget: new MathWidget(tex.trim(), name === 'InlineDisplayMath') }).range(from, to));
          }
          return false;
        }
        if (name === 'Link') {
          const node = ref.node;
          const marks = children(node, 'LinkMark');
          const [open, close] = marks;
          // `[text]` on its own is only a link if something defines it, which is not known here: leave it as text.
          if (!open || !close || (!node.getChild('URL') && !node.getChild('LinkLabel') && marks.length < 4)) return false;
          const shown = touches(from, to);
          add(style('cm-link'), open.to, close.from);
          marker(shown, from, open.to);
          marker(shown, close.from, to);
          return;
        }
        if (name === 'Image') return false;
        if (name === 'URL') {
          const parent = ref.node.parent?.name;
          if (parent === 'Link' || parent === 'Image') return false;
          add(style('cm-link'), from, to);
          return false;
        }
        if (name === 'Autolink') {
          const shown = touches(from, to);
          for (const mark of children(ref.node, 'LinkMark')) marker(shown, mark.from, mark.to);
          return;
        }
        if (name === 'Escape') {
          if (!touches(from, to)) add(hide, from, from + 1);
          else add(grey, from, from + 1);
          return false;
        }
        if (name === 'Entity') {
          if (!touches(from, to)) out.push(Decoration.replace({ widget: new TextWidget(decodeEntity(text(from, to))) }).range(from, to));
          return false;
        }
        if (name === 'Comment') {
          add(grey, from, to);
          return false;
        }
        if (name === 'HTMLTag') {
          if (closers.has(from)) return false;
          const tag = /^<([A-Za-z][\w-]*)(?:\s[^>]*)?>$/.exec(text(from, to))?.[1]?.toLowerCase();
          const effect = tag === undefined ? undefined : HTML_STYLE[tag];
          let close: SyntaxNode | null = null;
          if (tag !== undefined && effect !== undefined) {
            let open = 1;
            for (let next = ref.node.nextSibling; next; next = next.nextSibling) {
              if (next.name !== 'HTMLTag') continue;
              const source = text(next.from, next.to).toLowerCase();
              if (source === `</${tag}>`) open--;
              else if (new RegExp(`^<${tag}[\\s>]`).test(source)) open++;
              if (open === 0) {
                close = next;
                break;
              }
            }
          }
          if (!close) {
            add(grey, from, to);
            return false;
          }
          closers.add(close.from);
          const shown = touches(from, close.to);
          marker(shown, from, to);
          marker(shown, close.from, close.to);
          if (effect) add(style(effect), to, close.from);
          return false;
        }
        return;
      },
    });

    for (let pos = range.from; pos <= range.to; ) {
      const line = doc.lineAt(pos);
      pos = line.to + 1;
      const classes = lineClasses.get(line.from) ?? [];
      const source = classes.includes('cm-src');
      if (line.text.trim() === '') {
        if (!source) classes.push('cm-blank');
      }
      const prefix = linePrefix(state, line, tree);
      for (const span of prefix.hidden) add(hide, span.from, span.to);
      if (prefix.marker && prefix.task) {
        out.push(Decoration.replace({ widget: new CheckboxWidget(prefix.task.checked) }).range(prefix.marker.from, prefix.task.to));
      } else if (prefix.marker) {
        const widget = new BulletWidget(prefix.marker.text, prefix.marker.ordered);
        out.push(Decoration.replace({ widget }).range(prefix.marker.from, prefix.marker.to));
      }
      if (prefix.quoteDepth > 0) classes.push('cm-quote');
      const vars = [
        prefix.listDepth > 0 ? `--list:${prefix.listDepth}` : '',
        prefix.quoteDepth > 0 ? `--quote:${prefix.quoteDepth}` : '',
      ].filter(Boolean);
      if (classes.length === 0 && vars.length === 0) continue;
      const attributes: Record<string, string> = {};
      if (classes.length > 0) attributes.class = classes.join(' ');
      if (vars.length > 0) attributes.style = vars.join(';');
      out.push(Decoration.line({ attributes }).range(line.from));
    }
  }
  return Decoration.set(out, true);
}
