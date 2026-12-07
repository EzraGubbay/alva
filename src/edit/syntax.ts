// What Alva's Markdown has beyond CommonMark and GFM, as the editor's parser sees it: math, ==highlight==,
// [[wiki links]] and front matter. The Reading view gets the same constructs from Quire's pipeline.
import type { BlockContext, InlineContext, Line, MarkdownConfig } from '@lezer/markdown';

const DOLLAR = 36;
const BACKSLASH = 92;
const EQUALS = 61;
const OPEN_BRACKET = 91;

/** `$x$`, `$$x$$`, `\(x\)` and `\[x\]` inside a line of text. */
function parseInlineMath(cx: InlineContext, next: number, pos: number): number {
  let open: string;
  let close: string;
  if (next === DOLLAR) {
    open = close = cx.char(pos + 1) === DOLLAR ? '$$' : '$';
  } else if (next === BACKSLASH && (cx.char(pos + 1) === 40 || cx.char(pos + 1) === OPEN_BRACKET)) {
    open = cx.char(pos + 1) === 40 ? '\\(' : '\\[';
    close = open === '\\(' ? '\\)' : '\\]';
  } else {
    return -1;
  }
  const text = cx.slice(pos, cx.end);
  let end = -1;
  for (let i = open.length; i < text.length; i++) {
    if (text[i] === '\\' && !text.startsWith(close, i)) {
      i++;
      continue;
    }
    if (text.startsWith(close, i)) {
      // `$$` inside single-dollar math is not its end.
      if (close === '$' && text[i + 1] === '$') {
        i++;
        continue;
      }
      end = i;
      break;
    }
  }
  if (end <= open.length || text.slice(open.length, end).trim() === '') return -1;
  const from = pos;
  const to = pos + end + close.length;
  const display = open === '$$' || open === '\\[';
  return cx.addElement(
    cx.elt(display ? 'InlineDisplayMath' : 'InlineMath', from, to, [
      cx.elt('MathMark', from, from + open.length),
      cx.elt('MathMark', to - close.length, to),
    ]),
  );
}

/** A block that opens with `$$` or `\[` on a line of its own and runs to the matching closing line. */
function parseMathBlock(cx: BlockContext, line: Line): boolean {
  const first = line.text.slice(line.pos).trimEnd();
  const close = first === '$$' ? '$$' : first === '\\[' ? '\\]' : null;
  if (!close) return false;
  const from = cx.lineStart + line.pos;
  const marks = [cx.elt('MathMark', from, from + first.length)];
  let to = from + first.length;
  let closed = false;
  // Inside a quote or a list item the lines carry that structure in front; the block ends where it does.
  // (`depth` is how much of that structure the line continues; the parser has it, its types do not.)
  while (cx.nextLine() && (line as unknown as { depth: number }).depth >= cx.depth) {
    to = cx.lineStart + line.text.length;
    if (line.text.slice(line.pos).trim() === close) {
      const at = cx.lineStart + line.text.indexOf(close, line.pos);
      marks.push(cx.elt('MathMark', at, at + close.length));
      closed = true;
      cx.nextLine();
      break;
    }
  }
  if (!closed) to = cx.prevLineEnd();
  cx.addElement(cx.elt('MathBlock', from, to, marks));
  return true;
}

/** YAML front matter: only at the very start of the file, between a `---` line and a `---` or `...` line. */
function parseFrontMatter(cx: BlockContext, line: Line): boolean {
  if (cx.lineStart !== 0 || !/^---[ \t]*$/.test(line.text)) return false;
  // Without a closing line this is a rule, not front matter. The parser cannot go back once lines are taken, so
  // the text is looked at first. (The parser has its input; its types do not show it.)
  const input = (cx as unknown as { input?: { length: number; read(from: number, to: number): string } }).input;
  if (input && !/\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.test(input.read(0, input.length))) return false;
  const marks = [cx.elt('FrontMatterMark', 0, 3)];
  let end = -1;
  while (cx.nextLine()) {
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line.text)) {
      marks.push(cx.elt('FrontMatterMark', cx.lineStart, cx.lineStart + 3));
      end = cx.lineStart + line.text.length;
      cx.nextLine();
      break;
    }
  }
  // Without a closing line this is not front matter. The parser cannot go back, so the lines become a plain block.
  cx.addElement(cx.elt(end === -1 ? 'Paragraph' : 'FrontMatter', 0, end === -1 ? cx.prevLineEnd() : end, end === -1 ? [] : marks));
  return true;
}

const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' };

export const alvaMarkdown: MarkdownConfig = {
  defineNodes: [
    { name: 'InlineMath' },
    { name: 'InlineDisplayMath' },
    { name: 'MathBlock', block: true },
    { name: 'MathMark' },
    { name: 'Highlight' },
    { name: 'HighlightMark' },
    { name: 'WikiLink' },
    { name: 'WikiLinkMark' },
    { name: 'FrontMatter', block: true },
    { name: 'FrontMatterMark' },
  ],
  parseBlock: [
    { name: 'FrontMatter', parse: parseFrontMatter, before: 'HorizontalRule' },
    { name: 'MathBlock', parse: parseMathBlock, before: 'FencedCode' },
  ],
  parseInline: [
    { name: 'InlineMath', parse: parseInlineMath, before: 'Escape' },
    {
      name: 'Highlight',
      parse(cx, next, pos) {
        if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS) return -1;
        const before = cx.slice(pos - 1, pos);
        const after = cx.slice(pos + 2, pos + 3);
        const spaceBefore = pos === cx.offset || /\s/.test(before);
        const spaceAfter = pos + 2 >= cx.end || /\s/.test(after);
        return cx.addDelimiter(HighlightDelim, pos, pos + 2, !spaceAfter, !spaceBefore);
      },
      after: 'Emphasis',
    },
    {
      name: 'WikiLink',
      parse(cx, next, pos) {
        if (next !== OPEN_BRACKET || cx.char(pos + 1) !== OPEN_BRACKET) return -1;
        const match = /^\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/.exec(cx.slice(pos, cx.end));
        if (!match || !(match[1] as string).trim()) return -1;
        const to = pos + match[0].length;
        // With a label, everything up to and including the bar is markup; the label is what shows.
        const open = match[2] === undefined ? pos + 2 : pos + 2 + (match[1] as string).length + 1;
        return cx.addElement(
          cx.elt('WikiLink', pos, to, [cx.elt('WikiLinkMark', pos, open), cx.elt('WikiLinkMark', to - 2, to)]),
        );
      },
      before: 'Link',
    },
  ],
};
