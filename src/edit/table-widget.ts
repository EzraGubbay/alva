// A table in the Edit view. It never shows its pipes: a click edits one cell, Tab and Shift-Tab move between
// cells, and a context menu adds and removes rows and columns.
import { type EditorView, WidgetType } from '@codemirror/view';
import { typeset } from '../math';
import { sanitize } from '../render/sanitize';
import { afterPaint } from './widgets';
import { editTable, escapeCell, parseTable, type Table, type TableEdit } from './table';

// The cells' rendered contents, by the table's source.
const rendered = new Map<string, string[][]>();

async function renderCells(source: string): Promise<string[][]> {
  const known = rendered.get(source);
  if (known) return known;
  await afterPaint();
  const { renderDocument } = await import('../render/document');
  const holder = document.createElement('div');
  holder.innerHTML = sanitize((await renderDocument(source)).html);
  const cells = [...holder.querySelectorAll('tr')].map((row) => [...row.children].map((cell) => cell.innerHTML));
  if (rendered.size > 100) rendered.delete(rendered.keys().next().value as string);
  rendered.set(source, cells);
  return cells;
}

interface Live {
  source: string;
  table: Table;
  /** The cell to start editing once the table has been drawn again: after Tab, or a new row. */
  next: { row: number; column: number } | null;
}

const live = new WeakMap<HTMLElement, Live>();
let menu: HTMLElement | null = null;
const closeMenu = () => {
  menu?.remove();
  menu = null;
};

function cellAt(dom: HTMLElement, row: number, column: number): HTMLElement | null {
  return dom.querySelector<HTMLElement>(`[data-row="${row}"][data-column="${column}"]`);
}

function apply(view: EditorView, dom: HTMLElement, edit: TableEdit): void {
  const state = live.get(dom);
  // A table that has left the page (its tab was switched away) is no longer this view's to change.
  if (!state || !dom.isConnected) return;
  const from = view.posAtDOM(dom);
  const cell = edit.kind === 'cell' ? state.table.rows[edit.row]?.[edit.column] : undefined;
  if (edit.kind === 'cell' && cell) {
    // Only this cell's text changes; the rest of the table keeps every character.
    view.dispatch({ changes: { from: from + cell.from, to: from + cell.to, insert: ` ${escapeCell(edit.text)} ` }, userEvent: 'input.table' });
  } else {
    view.dispatch({
      changes: { from, to: from + state.source.length, insert: editTable(state.table, edit) },
      userEvent: 'input.table',
    });
  }
}

function draw(view: EditorView, dom: HTMLElement, source: string): void {
  const table = parseTable(source);
  const previous = live.get(dom);
  const state: Live = { source, table: table ?? { rows: [], align: [], lines: [] }, next: previous?.next ?? null };
  live.set(dom, state);
  if (!table) {
    dom.textContent = source;
    return;
  }
  const width = Math.max(table.align.length, ...table.rows.map((row) => row.length));
  const el = document.createElement('table');
  const cells: HTMLElement[][] = [];
  table.rows.forEach((row, r) => {
    const tr = (r === 0 ? el.createTHead() : el.tBodies[0] ?? el.createTBody()).insertRow();
    cells.push(
      Array.from({ length: width }, (_, c) => {
        const cell = document.createElement(r === 0 ? 'th' : 'td');
        cell.dataset.row = String(r);
        cell.dataset.column = String(c);
        cell.dir = 'auto';
        const align = table.align[c];
        if (align) cell.style.textAlign = align;
        cell.textContent = row[c]?.text ?? '';
        tr.append(cell);
        return cell;
      }),
    );
  });
  dom.replaceChildren(el);
  void renderCells(source).then(async (html) => {
    if (live.get(dom) !== state) return;
    cells.forEach((row, r) =>
      row.forEach((cell, c) => {
        if (cell.isContentEditable) return;
        cell.innerHTML = html[r]?.[c] ?? '';
      }),
    );
    if (/\$|\\\(|\\\[/.test(source)) await typeset(dom, () => live.get(dom) === state).catch(() => {});
    view.requestMeasure();
  });
  if (state.next) {
    const { row, column } = state.next;
    state.next = null;
    const target = cellAt(dom, row, column);
    if (target) startEdit(view, dom, target);
  }
}

function startEdit(view: EditorView, dom: HTMLElement, cell: HTMLElement): void {
  const state = live.get(dom);
  if (!state || cell.isContentEditable) return;
  const row = Number(cell.dataset.row);
  const column = Number(cell.dataset.column);
  const before = state.table.rows[row]?.[column]?.text ?? '';
  const shown = cell.innerHTML;
  cell.contentEditable = 'plaintext-only';
  const editable = before.replace(/<br\s*\/?>/gi, '\n');
  cell.textContent = editable;
  cell.classList.add('cm-cell-editing');
  cell.focus();
  const selection = getSelection();
  selection?.selectAllChildren(cell);
  selection?.collapseToEnd();
  let finished = false;
  const finish = (keep: boolean, next: { row: number; column: number } | null) => {
    if (finished) return;
    finished = true;
    cell.removeEventListener('keydown', onKey);
    cell.removeEventListener('blur', onBlur);
    cell.contentEditable = 'false';
    cell.classList.remove('cm-cell-editing');
    const text = escapeCell(cell.textContent ?? '');
    // Changed means changed by typing: a cell that was only clicked is written back as it was.
    const changed = (cell.textContent ?? '') !== editable;
    const rows = state.table.rows.length;
    const columns = cell.parentElement?.childElementCount ?? 1;
    if (next && next.row >= rows) {
      // Tab in the last cell makes a new row.
      state.next = { row: rows, column: 0 };
      if (keep && changed) apply(view, dom, { kind: 'cell', row, column, text });
      const fresh = live.get(dom) ?? state;
      fresh.next = { row: rows, column: 0 };
      apply(view, dom, { kind: 'row-below', row: rows - 1 });
      return;
    }
    const target = next && next.row >= 0 && next.column >= 0 && next.column < columns ? next : null;
    if (keep && changed) {
      state.next = target;
      apply(view, dom, { kind: 'cell', row, column, text });
      return;
    }
    cell.innerHTML = shown;
    // A cell entered before its contents were drawn was showing plain text: it gets the drawn contents now.
    void renderCells(state.source).then(async (html) => {
      if (live.get(dom) !== state || cell.isContentEditable) return;
      cell.innerHTML = html[row]?.[column] ?? '';
      if (/\$|\\\(|\\\[/.test(before)) await typeset(cell, () => live.get(dom) === state).catch(() => {});
      view.requestMeasure();
    });
    const to = target && cellAt(dom, target.row, target.column);
    if (to) startEdit(view, dom, to);
  };
  const step = (by: number) => {
    const columns = cell.parentElement?.childElementCount ?? 1;
    const index = row * columns + column + by;
    return index < 0 ? null : { row: Math.floor(index / columns), column: index % columns };
  };
  const onKey = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === 'Tab') {
      event.preventDefault();
      finish(true, step(event.shiftKey ? -1 : 1));
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      finish(true, row + 1 < state.table.rows.length ? { row: row + 1, column } : null);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false, null);
    }
  };
  const onBlur = () => finish(true, null);
  cell.addEventListener('keydown', onKey);
  cell.addEventListener('blur', onBlur);
}

function openMenu(view: EditorView, dom: HTMLElement, cell: HTMLElement, x: number, y: number): void {
  closeMenu();
  const row = Number(cell.dataset.row);
  const column = Number(cell.dataset.column);
  const el = document.createElement('div');
  el.className = 'alva-menu';
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  const items: [string, TableEdit][] = [
    ['Insert Row Above', { kind: 'row-above', row }],
    ['Insert Row Below', { kind: 'row-below', row }],
    ['Insert Column Left', { kind: 'column-left', column }],
    ['Insert Column Right', { kind: 'column-right', column }],
    ['Delete Row', { kind: 'row-delete', row }],
    ['Delete Column', { kind: 'column-delete', column }],
  ];
  for (const [label, edit] of items) {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    // The header row stays: a table cannot be without one.
    button.disabled = edit.kind === 'row-delete' && row === 0;
    button.addEventListener('mousedown', (event) => {
      event.preventDefault();
      closeMenu();
      apply(view, dom, edit);
    });
    el.append(button);
  }
  document.body.append(el);
  menu = el;
  // Keep it inside the window.
  const box = el.getBoundingClientRect();
  if (box.right > innerWidth) el.style.left = `${Math.max(4, innerWidth - box.width - 4)}px`;
  if (box.bottom > innerHeight) el.style.top = `${Math.max(4, innerHeight - box.height - 4)}px`;
  setTimeout(() => {
    addEventListener('mousedown', closeMenu, { once: true });
    addEventListener('keydown', closeMenu, { once: true });
    addEventListener('blur', closeMenu, { once: true });
  });
}

export class TableWidget extends WidgetType {
  constructor(readonly source: string) {
    super();
  }
  override eq(other: TableWidget) {
    return other.source === this.source;
  }
  toDOM(view: EditorView) {
    const dom = document.createElement('div');
    dom.className = 'cm-block cm-block-table reading-body';
    dom.addEventListener('mousedown', (event) => {
      const cell = (event.target as Element).closest<HTMLElement>('th, td');
      if (!cell || event.button !== 0 || cell.isContentEditable) return;
      event.preventDefault();
      startEdit(view, dom, cell);
    });
    dom.addEventListener('contextmenu', (event) => {
      const cell = (event.target as Element).closest<HTMLElement>('th, td');
      if (!cell) return;
      event.preventDefault();
      openMenu(view, dom, cell, event.clientX, event.clientY);
    });
    draw(view, dom, this.source);
    return dom;
  }
  /** The same table with new text keeps its element, so a cell being moved to can take the keyboard. */
  override updateDOM(dom: HTMLElement, view: EditorView) {
    if (!live.has(dom)) return false;
    draw(view, dom, this.source);
    return true;
  }
  override ignoreEvent() {
    return true;
  }
}
