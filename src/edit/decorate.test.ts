import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import type { Decoration } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { language } from '../editor';
import { buildDecorations } from './decorate';
import { linePrefix } from './prefix';
import { BulletWidget, CheckboxWidget, ImageWidget, MathWidget, RuleWidget, TextWidget } from './widgets';

function build(doc: string, ...ends: number[]) {
  const state = EditorState.create({ doc, extensions: [language] });
  const tree = ensureSyntaxTree(state, doc.length, 1e9);
  if (!tree) throw new Error('no tree');
  return { state, tree, set: buildDecorations(state, tree, [{ from: 0, to: doc.length }], ends) };
}

function describeWidget(deco: Decoration): string {
  const widget = deco.spec.widget as unknown;
  if (widget instanceof BulletWidget) return widget.ordered ? `${widget.text} ` : '• ';
  if (widget instanceof CheckboxWidget) return widget.checked ? '☑ ' : '☐ ';
  if (widget instanceof MathWidget) return `⟦${widget.display ? 'D:' : ''}${widget.tex}⟧`;
  if (widget instanceof RuleWidget) return '⎯';
  if (widget instanceof ImageWidget) return `⟦img:${widget.src}|${widget.alt}${widget.selected ? '|selected' : ''}⟧`;
  if (widget instanceof TextWidget) return widget.text;
  return '';
}

/** What the reader sees: the text with hidden source taken out and widgets written as symbols. */
function seen(doc: string, ...ends: number[]): string {
  const { set } = build(doc, ...ends);
  let out = '';
  let pos = 0;
  const cursor = set.iter();
  for (; cursor.value; cursor.next()) {
    if (cursor.value.spec.class !== undefined || cursor.value.spec.attributes !== undefined) continue;
    if (cursor.from < pos) throw new Error('overlapping replacements');
    out += doc.slice(pos, cursor.from) + describeWidget(cursor.value);
    pos = cursor.to;
  }
  return out + doc.slice(pos);
}

/** The classes on a stretch of text or on a line. */
function classesAt(doc: string, pos: number, ...ends: number[]): string[] {
  const { set } = build(doc, ...ends);
  const out: string[] = [];
  set.between(pos, pos + 1, (from, to, deco) => {
    const name = (deco.spec.class ?? deco.spec.attributes?.class) as string | undefined;
    if (name && (from < to ? from <= pos && to > pos : from === pos)) out.push(...name.split(' '));
  });
  return out.sort();
}

describe('the basic rule', () => {
  const doc = 'a **bold** b';
  it('hides markers away from the caret', () => {
    expect(seen(doc)).toBe('a bold b');
    expect(seen(doc, 0)).toBe('a bold b');
    expect(seen(doc, 12)).toBe('a bold b');
  });
  it('shows them when the caret is inside the element or touching its edge', () => {
    for (const caret of [2, 4, 6, 10]) expect(seen(doc, caret)).toBe(doc);
    expect(seen(doc, 1)).toBe('a bold b');
    expect(seen(doc, 11)).toBe('a bold b');
  });
  it('shows them when either end of a selection is inside', () => {
    expect(seen(doc, 0, 5)).toBe(doc);
    expect(seen(doc, 5, 12)).toBe(doc);
  });
  it('keeps an element rendered that lies fully inside a selection', () => {
    expect(seen(doc, 0, 12)).toBe('a bold b');
  });
  it('judges nested elements separately', () => {
    const nested = '**bold with `code`**';
    expect(seen(nested, 4)).toBe('**bold with code**');
    expect(seen(nested, 14)).toBe(nested);
  });
  it('keeps the styling while the markers show, and greys the markers', () => {
    expect(classesAt(doc, 5, 5)).toEqual(['cm-strong']);
    expect(classesAt(doc, 2, 5)).toEqual(['cm-mark', 'cm-strong']);
  });
  it('renders everything when the editor has no focus', () => {
    expect(seen('# T\n\n*a* `b` [c](d) $x$')).toBe('T\n\na b c ⟦x⟧');
  });
});

describe('headings', () => {
  const doc = '## Title';
  it('are styled, without their marks', () => {
    expect(seen(doc)).toBe('Title');
    expect(classesAt(doc, 0)).toEqual(['cm-h', 'cm-h2']);
  });
  it('show the marks only while the caret touches them', () => {
    for (const caret of [0, 1, 2]) expect(seen(doc, caret)).toBe(doc);
    for (const caret of [3, 5, 8]) expect(seen(doc, caret)).toBe('Title');
    expect(seen(doc, 4, 7)).toBe('Title');
  });
  it('treat closing marks the same way, for their own range', () => {
    const closed = '## Title ##';
    expect(seen(closed, 5)).toBe('Title');
    expect(seen(closed, 11)).toBe('Title ##');
    expect(seen(closed, 1)).toBe('## Title');
  });
  it('apply the basic rule to what is inside', () => {
    expect(seen('# A **b** c', 7)).toBe('A **b** c');
  });
});

describe('inline elements', () => {
  it.each([
    ['*em*', 'em', 'cm-em'],
    ['_em_', 'em', 'cm-em'],
    ['~~gone~~', 'gone', 'cm-strike'],
    ['==lit==', 'lit', 'cm-highlight'],
    ['`code`', 'code', 'cm-code'],
  ])('%s', (source, result, name) => {
    const doc = `x ${source} y`;
    expect(seen(doc)).toBe(`x ${result} y`);
    expect(seen(doc, 4)).toBe(doc);
    expect(classesAt(doc, 2 + source.indexOf(result))).toContain(name);
  });
  it('links show their text, and their address only with the caret there', () => {
    const doc = 'see [text](https://a.b) now';
    expect(seen(doc)).toBe('see text now');
    expect(seen(doc, 6)).toBe(doc);
    expect(classesAt(doc, 6)).toEqual(['cm-link']);
    expect(classesAt(doc, 12, 6)).toEqual(['cm-mark']);
  });
  it('brackets that are not a link stay as they are', () => {
    expect(seen('see [1] and [!note] here')).toBe('see [1] and [!note] here');
  });
  it('wiki links show their label', () => {
    expect(seen('a [[Name|label]] b')).toBe('a label b');
    expect(seen('a [[Name]] b')).toBe('a Name b');
    expect(seen('a [[Name|label]] b', 5)).toBe('a [[Name|label]] b');
  });
  it('inline math is typeset, and source with the caret there', () => {
    expect(seen('a $x^2$ b \\(y\\) c $$z$$')).toBe('a ⟦x^2⟧ b ⟦y⟧ c ⟦D:z⟧');
    expect(seen('a $x^2$ b', 4)).toBe('a $x^2$ b');
    expect(classesAt('a $x^2$ b', 4, 4)).toEqual(['cm-math-source']);
  });
  it('an image never becomes source', () => {
    const doc = 'a ![alt text](pic.png "t") b';
    expect(seen(doc)).toBe('a ⟦img:pic.png|alt text⟧ b');
    expect(seen(doc, 5)).toBe('a ⟦img:pic.png|alt text⟧ b');
    expect(seen(doc, 2, 26)).toBe('a ⟦img:pic.png|alt text|selected⟧ b');
    expect(seen('![alt][ref]')).toBe('![alt][ref]');
  });
  it('what runs over a line break is never hidden', () => {
    for (const doc of ['![alt\ntext](x.png)', 'a <span\nclass="x">b</span>', '[a](http://x\n"title")', '[a](\nhttp://x)']) {
      expect(seen(doc)).toBe(doc);
    }
  });
  it('escapes and entities show the character', () => {
    expect(seen('a \\* b &amp; c')).toBe('a * b & c');
    expect(seen('a \\* b &amp; c', 3)).toBe('a \\* b & c');
    expect(seen('a \\* b &amp; c', 9)).toBe('a * b &amp; c');
  });
  it('inline HTML shows its effect, and its tags with the caret there', () => {
    expect(seen('H<sub>2</sub>O')).toBe('H2O');
    expect(classesAt('H<sub>2</sub>O', 6)).toEqual(['cm-sub']);
    expect(seen('H<sub>2</sub>O', 6)).toBe('H<sub>2</sub>O');
    expect(seen('a <unknown> b')).toBe('a <unknown> b');
  });
});

describe('lists and quotes never become source', () => {
  it('bullets, numbers and task boxes', () => {
    expect(seen('- one\n  - two\n1. three\n- [ ] todo\n- [x] done', 3, 10, 18, 28)).toBe(
      '• one\n• two\n1. three\n☐ todo\n☑ done',
    );
  });
  it('a lone marker is still text being typed', () => {
    expect(seen('-', 1)).toBe('-');
    expect(seen('- ', 2)).toBe('• ');
  });
  it('quote marks, also nested and with a list inside', () => {
    expect(seen('> one\n> > two\n> - three', 3)).toBe('one\ntwo\n• three');
    expect(classesAt('> one', 0)).toEqual(['cm-quote']);
  });
  it('later lines of an item lose the indentation that puts them there', () => {
    expect(seen('- one\n  more\n\n      code')).toBe('• one\nmore\n\n    code');
  });
  it('the prefix says where the text starts and what ends it', () => {
    const { state } = build('> - [ ] x\n  - y\n    z');
    const at = (n: number) => linePrefix(state, state.doc.line(n));
    expect([at(1).end, at(1).last, at(1).quoteDepth, at(1).listDepth]).toEqual([8, 'list', 1, 1]);
    expect(at(1).task?.checked).toBe(false);
  });
});

describe('blocks', () => {
  it('a rule is a line, and its source with the caret there', () => {
    expect(seen('a\n\n---\n\nb')).toBe('a\n\n⎯\n\nb');
    expect(seen('a\n\n---\n\nb', 4)).toBe('a\n\n---\n\nb');
  });
  it('blank lines are marked, except inside source blocks', () => {
    expect(classesAt('a\n\nb', 2)).toEqual(['cm-blank']);
    expect(classesAt('```\n\n```', 4)).toEqual(['cm-code-line']);
  });
  it('code is a box, with its fences showing only while the caret is in it', () => {
    const doc = 'a\n\n```js\nlet a;\n```';
    expect(classesAt(doc, 3)).toEqual(['cm-code-first', 'cm-code-line', 'cm-fence-hidden']);
    expect(classesAt(doc, 9)).toEqual(['cm-code-line']);
    expect(classesAt(doc, 16)).toEqual(['cm-code-last', 'cm-code-line', 'cm-fence-hidden']);
    expect(classesAt(doc, 3, 10)).toEqual(['cm-code-first', 'cm-code-line', 'cm-mark']);
  });
  it('front matter is edited in place, with grey marks', () => {
    const doc = '---\ntitle: T\n---\n\n# H';
    expect(seen(doc)).toBe('---\ntitle: T\n---\n\nH');
    expect(classesAt(doc, 0)).toEqual(['cm-code-first', 'cm-code-line', 'cm-front', 'cm-mark']);
    expect(classesAt(doc, 4)).toEqual(['cm-code-line', 'cm-front']);
  });
  it('a callout keeps its box, and shows its marker only while the caret touches it', () => {
    const doc = '> [!theorem] Title\n> Body';
    expect(seen(doc)).toBe('Title\nBody');
    expect(seen(doc, 5)).toBe('[!theorem] Title\nBody');
    expect(seen(doc, 15)).toBe('Title\nBody');
    expect(classesAt(doc, 0)).toEqual(['cm-callout', 'cm-callout-first', 'cm-callout-title', 'cm-quote']);
    expect(classesAt(doc, 19)).toEqual(['cm-callout', 'cm-callout-last', 'cm-quote']);
    expect(seen('> [!note]\n> Body')).toBe('Note\nBody');
  });
  it('code keeps every character', () => {
    const doc = '```js\nconst a = **b**;\n```';
    expect(seen(doc)).toBe(doc);
  });
});
