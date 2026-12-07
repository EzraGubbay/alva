// What the Edit view draws in place of source text.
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

// Typeset formulas, by their TeX source. A formula on screen is a copy of the one kept here.
const formulas = new Map<string, HTMLElement>();
let generation = 0;

/** Forgets every typeset formula: the macros have changed. */
export function forgetFormulas(): void {
  formulas.clear();
  generation++;
}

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
  typesetFormula(tex, display).then(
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
