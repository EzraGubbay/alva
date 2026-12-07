// What the Edit view draws in place of source text.
import { syntaxTree } from '@codemirror/language';
import { type EditorView, WidgetType } from '@codemirror/view';
import { typesetFormula } from '../math';

export class BulletWidget extends WidgetType {
  constructor(
    readonly text: string,
    readonly ordered: boolean,
  ) {
    super();
  }
  override eq(other: BulletWidget) {
    return other.text === this.text && other.ordered === this.ordered;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = this.ordered ? 'cm-bullet cm-number' : 'cm-bullet';
    el.textContent = this.ordered ? this.text.replace(')', '.') : '•';
    return el;
  }
  override ignoreEvent() {
    return false;
  }
}

export class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  override eq(other: CheckboxWidget) {
    return other.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement('span');
    wrap.className = 'cm-bullet cm-task';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = this.checked;
    box.tabIndex = -1;
    box.addEventListener('mousedown', (event) => {
      event.preventDefault();
      // The widget stands for `- [ ] `: the box is the first bracket after where it starts.
      const from = view.posAtDOM(wrap);
      const line = view.state.doc.lineAt(from);
      const found = /\[([ xX])\]/.exec(line.text.slice(from - line.from));
      if (!found) return;
      const at = from + found.index + 1;
      view.dispatch({ changes: { from: at, to: at + 1, insert: found[1] === ' ' ? 'x' : ' ' }, userEvent: 'input.toggle' });
    });
    wrap.append(box);
    return wrap;
  }
  override ignoreEvent() {
    return true;
  }
}

export class RuleWidget extends WidgetType {
  override eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-rule';
    return el;
  }
  override ignoreEvent() {
    return false;
  }
}

export class TextWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  override eq(other: TextWidget) {
    return other.text === this.text;
  }
  toDOM() {
    const el = document.createElement('span');
    el.textContent = this.text;
    return el;
  }
  override ignoreEvent() {
    return false;
  }
}

/** How an image a document shows gets loaded. The app fills this in: local files are read through Rust. */
export const images = { load: (_src: string): Promise<string> => Promise.reject(new Error('no loader')) };

export class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly selected: boolean,
  ) {
    super();
  }
  override eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt && other.selected === this.selected;
  }
  toDOM(view: EditorView) {
    const img = document.createElement('img');
    img.className = this.selected ? 'cm-image cm-image-selected' : 'cm-image';
    img.alt = this.alt;
    img.draggable = false;
    img.addEventListener('load', () => view.requestMeasure());
    if (/^(?:https?:|data:image\/)/i.test(this.src)) img.src = this.src;
    else if (!/^[a-z][a-z0-9+.-]*:/i.test(this.src)) images.load(this.src).then((data) => (img.src = data), () => {});
    // A click selects the image; it never turns into source.
    img.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      let node = syntaxTree(view.state).resolveInner(view.posAtDOM(img), 1);
      while (node.name !== 'Image' && node.parent) node = node.parent;
      if (node.name !== 'Image') return;
      view.dispatch({ selection: { anchor: node.from, head: node.to }, userEvent: 'select.pointer' });
      view.focus();
    });
    return img;
  }
  override ignoreEvent() {
    return true;
  }
}

// Typeset formulas, by their TeX source. A formula on screen is a copy of the one kept here.
const formulas = new Map<string, HTMLElement>();
let generation = 0;

/** Forgets every typeset formula: the macros have changed. */
export function forgetFormulas(): void {
  formulas.clear();
  generation++;
}

/**
 * Resolves once the frame now being built is on screen. Typesetting and drawing wait for it, so the text of a
 * document is painted before the work of filling in its formulas, diagrams and tables begins.
 */
export const afterPaint = (): Promise<void> =>
  typeof requestAnimationFrame === 'function'
    ? new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)))
    : Promise.resolve();

/** Fills `host` with the typeset formula, at once when it is known and when MathJax is done otherwise. */
export function showFormula(host: HTMLElement, tex: string, display: boolean, done?: () => void): void {
  const key = `${display ? 'd' : 'i'}${tex}`;
  host.dataset.tex = key;
  const known = formulas.get(key);
  if (known) {
    host.replaceChildren(known.cloneNode(true));
    return;
  }
  if (!host.firstChild) host.textContent = tex;
  const asked = generation;
  afterPaint()
    .then(() => typesetFormula(tex, display))
    .then(
    (node) => {
      if (asked === generation) formulas.set(key, node);
      // The host may have been given another formula since.
      if (host.dataset.tex !== key) return;
      host.replaceChildren(node.cloneNode(true));
      done?.();
    },
    () => {},
  );
}

export class MathWidget extends WidgetType {
  readonly generation = generation;
  constructor(
    readonly tex: string,
    readonly display: boolean,
  ) {
    super();
  }
  override eq(other: MathWidget) {
    return other.tex === this.tex && other.display === this.display && other.generation === this.generation;
  }
  toDOM(view: EditorView) {
    const el = document.createElement('span');
    el.className = this.display ? 'cm-math cm-math-display' : 'cm-math';
    showFormula(el, this.tex, this.display, () => view.requestMeasure());
    return el;
  }
  override ignoreEvent() {
    return false;
  }
}
