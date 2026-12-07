// The part of a line that is structure, not text: quote marks, list indentation, the list marker and a task box.
// The Edit view never shows it as source, and the caret never rests inside it.
import { syntaxTree } from '@codemirror/language';
import type { EditorState, Line } from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';

export interface Span {
  from: number;
  to: number;
}

export interface LinePrefix {
  /** Where the line's own text starts. */
  end: number;
  quoteDepth: number;
  listDepth: number;
  /** Quote marks and list indentation: never shown. */
  hidden: Span[];
  /** The list marker with the space after it, drawn as a bullet or a number. */
  marker: (Span & { text: string; ordered: boolean }) | null;
  /** The `[ ]` of a task with the space after it, drawn as a checkbox. `at` is the bracket. */
  task: (Span & { at: number; checked: boolean }) | null;
  /** What ends the prefix, which is what Backspace at `end` takes away. */
  last: 'list' | 'quote' | 'indent' | null;
}

const isSpace = (ch: string | undefined) => ch === ' ' || ch === '\t';

function enclosing(node: SyntaxNode | null, name: string): SyntaxNode | null {
  for (let at = node; at; at = at.parent) if (at.name === name) return at;
  return null;
}

function depth(node: SyntaxNode | null, name: string): number {
  let count = 0;
  for (let at = node; at; at = at.parent) if (at.name === name) count++;
  return count;
}

export function linePrefix(state: EditorState, line: Line, tree: Tree = syntaxTree(state)): LinePrefix {
  const text = line.text;
  const at = (index: number) => line.from + index;
  const prefix: LinePrefix = { end: line.from, quoteDepth: 0, listDepth: 0, hidden: [], marker: null, task: null, last: null };
  let i = 0;
  let content: SyntaxNode | null = null;
  for (;;) {
    let j = i;
    while (isSpace(text[j])) j++;
    if (j >= text.length) break;
    const node = tree.resolveInner(at(j), 1);
    content = node;
    // Inside a block such as display math the parser does not mark the `>` of each line, so the text decides.
    if (text[j] === '>' && depth(node, 'Blockquote') > prefix.quoteDepth) {
      let to = j + 1;
      if (isSpace(text[to])) to++;
      prefix.hidden.push({ from: at(i), to: at(to) });
      prefix.quoteDepth++;
      prefix.last = 'quote';
      i = to;
      continue;
    }
    // A marker only counts once the space after it is there: a lone `-` is still text being typed.
    if (node.name === 'ListMark' && node.from === at(j) && isSpace(text[node.to - line.from])) {
      if (j > i) prefix.hidden.push({ from: at(i), to: at(j) });
      const to = node.to - line.from + 1;
      prefix.marker = { from: at(j), to: at(to), text: text.slice(j, to - 1), ordered: node.parent?.parent?.name === 'OrderedList' };
      prefix.listDepth = depth(node, 'ListItem');
      prefix.last = 'list';
      i = to;
      const next = tree.resolveInner(at(i), 1);
      if (next.name === 'TaskMarker' && next.from === at(i)) {
        let end = next.to - line.from;
        const checked = /x/i.test(text.slice(i, end));
        if (isSpace(text[end])) end++;
        prefix.task = { from: at(i), to: at(end), at: at(i), checked };
        i = end;
      }
      content = null;
      break;
    }
    // A later line of a list item: its indentation, up to where the item's text starts, is structure too.
    const item = enclosing(node, 'ListItem');
    const mark = item?.firstChild;
    if (item && mark?.name === 'ListMark' && item.from < line.from) {
      const first = state.doc.lineAt(mark.from);
      let lead = 0;
      for (const match of first.text.matchAll(/\s*>\s?/gy)) lead = (match.index ?? 0) + match[0].length;
      const column = mark.to + 1 - first.from - lead;
      const take = Math.min(j - i, column);
      if (take > 0) {
        prefix.hidden.push({ from: at(i), to: at(i + take) });
        prefix.last = 'indent';
        i += take;
      }
    }
    break;
  }
  if (content) prefix.listDepth = depth(content, 'ListItem');
  if (content) prefix.quoteDepth = Math.max(prefix.quoteDepth, depth(content, 'Blockquote'));
  prefix.end = at(i);
  return prefix;
}
