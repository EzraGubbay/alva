// A Markdown table as rows of cells, and the edits the Edit view makes to one.

export type Align = 'left' | 'center' | 'right' | null;

export interface Cell {
  /** The cell's text as written, without the spaces around it. */
  text: string;
  /** Where the cell sits in the table's source, between its two pipes. */
  from: number;
  to: number;
}

export interface Table {
  /** The header row, then the body rows. */
  rows: Cell[][];
  align: Align[];
  /** The source, line by line: an edit to one row leaves the others as they were written. */
  lines: string[];
}

function splitRow(line: string, offset: number): Cell[] {
  const cells: Cell[] = [];
  let start = 0;
  // A row may start with spaces and a pipe; neither is a cell.
  const lead = /^\s*\|?/.exec(line)?.[0].length ?? 0;
  start = lead;
  const push = (end: number) => {
    cells.push({ text: line.slice(start, end).trim(), from: offset + start, to: offset + end });
    start = end + 1;
  };
  for (let i = lead; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === '|') push(i);
  }
  // What follows the last pipe is a cell only when something is there.
  if (line.slice(start).trim() !== '') push(line.length);
  return cells;
}

export function parseTable(source: string): Table | null {
  const lines = source.split('\n');
  const delimiter = lines[1];
  if (lines.length < 2 || delimiter === undefined || !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(delimiter)) return null;
  const rows: Cell[][] = [];
  let offset = 0;
  lines.forEach((line, index) => {
    if (index !== 1) rows.push(splitRow(line, offset));
    offset += line.length + 1;
  });
  const align = splitRow(delimiter, 0).map(({ text }): Align => {
    const left = text.startsWith(':');
    const right = text.endsWith(':');
    return left && right ? 'center' : right ? 'right' : left ? 'left' : null;
  });
  return { rows, align, lines };
}

/** What a cell's text has to become to sit between pipes on one line. */
export const escapeCell = (text: string): string =>
  text
    .replace(/\r?\n/g, '<br>')
    .replace(/(?<!\\)\|/g, '\\|')
    .trim();

const RULE: Record<string, string> = { left: ':---', center: ':---:', right: '---:' };

export function serializeTable(rows: string[][], align: Align[]): string {
  const width = Math.max(1, ...rows.map((row) => row.length));
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`;
  const [head = [], ...body] = rows;
  const rule = `| ${Array.from({ length: width }, (_, i) => RULE[align[i] ?? ''] ?? '---').join(' | ')} |`;
  return [line(head), rule, ...body.map(line)].join('\n');
}

export type TableEdit =
  | { kind: 'row-above' | 'row-below' | 'row-delete'; row: number }
  | { kind: 'column-left' | 'column-right' | 'column-delete'; column: number }
  | { kind: 'cell'; row: number; column: number; text: string };

/** The table's source after an edit to its shape, or to a cell its row does not have yet. */
export function editTable(table: Table, edit: TableEdit): string {
  // Rows are lines: adding, removing or completing one touches only that line.
  if ('row' in edit && table.lines.length > 0) {
    const cells = Math.max(table.align.length, ...table.rows.map((row) => row.length));
    const line = (texts: string[]) => `| ${Array.from({ length: cells }, (_, i) => texts[i] ?? '').join(' | ')} |`;
    const lines = [...table.lines];
    // The delimiter is line 1, so body row r is line r + 1.
    const at = (row: number) => (row === 0 ? 0 : row + 1);
    if (edit.kind === 'cell') {
      const texts = (table.rows[edit.row] ?? []).map((cell) => cell.text);
      texts[edit.column] = escapeCell(edit.text);
      lines[at(edit.row)] = line(texts);
    } else if (edit.kind === 'row-above') lines.splice(Math.max(2, at(edit.row)), 0, line([]));
    else if (edit.kind === 'row-below') lines.splice(Math.max(2, at(edit.row) + 1), 0, line([]));
    else if (edit.row > 0) lines.splice(at(edit.row), 1);
    return lines.join('\n');
  }
  const width = Math.max(table.align.length, ...table.rows.map((row) => row.length));
  let rows = table.rows.map((row) => Array.from({ length: width }, (_, i) => row[i]?.text ?? ''));
  let align = Array.from({ length: width }, (_, i) => table.align[i] ?? null);
  const blank = () => Array.from({ length: width }, () => '');
  if (edit.kind === 'cell') {
    while (rows.length <= edit.row) rows.push(blank());
    (rows[edit.row] as string[])[edit.column] = escapeCell(edit.text);
  } else if (edit.kind === 'row-above') {
    // Nothing goes above the header: a row "above" it is the first body row.
    rows.splice(Math.max(1, edit.row), 0, blank());
  } else if (edit.kind === 'row-below') {
    rows.splice(edit.row + 1, 0, blank());
  } else if (edit.kind === 'row-delete') {
    if (edit.row > 0) rows.splice(edit.row, 1);
  } else if ('column' in edit) {
    const at = edit.kind === 'column-right' ? edit.column + 1 : edit.column;
    if (edit.kind === 'column-delete') {
      if (width > 1) {
        rows = rows.map((row) => row.filter((_, i) => i !== at));
        align = align.filter((_, i) => i !== at);
      }
    } else {
      for (const row of rows) row.splice(at, 0, '');
      align.splice(at, 0, null);
    }
  }
  return serializeTable(rows, align);
}
