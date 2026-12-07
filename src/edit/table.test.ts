import { describe, expect, it } from 'vitest';
import { editTable, escapeCell, parseTable, type Table } from './table';

const SOURCE = '| A | B |\n|:--|--:|\n| 1 | x \\| y |\n| 2 |';
const table = parseTable(SOURCE) as Table;
const texts = (source: string) => (parseTable(source) as Table).rows.map((row) => row.map((cell) => cell.text));

describe('tables', () => {
  it('reads rows, alignment and escaped pipes', () => {
    expect(table.rows.map((row) => row.map((cell) => cell.text))).toEqual([['A', 'B'], ['1', 'x \\| y'], ['2']]);
    expect(table.align).toEqual(['left', 'right']);
    expect(parseTable('not a table\nat all')).toBeNull();
  });
  it('knows where each cell is, so one cell can be replaced and nothing else', () => {
    const cell = table.rows[1]?.[0];
    expect(cell && SOURCE.slice(cell.from, cell.to)).toBe(' 1 ');
    const last = table.rows[1]?.[1];
    expect(last && SOURCE.slice(last.from, last.to)).toBe(' x \\| y ');
  });
  it('reads tables without outer pipes', () => {
    expect(texts('A | B\n--|--\n1 | 2')).toEqual([['A', 'B'], ['1', '2']]);
  });
  it('adds and removes rows and columns', () => {
    expect(editTable(table, { kind: 'row-below', row: 1 })).toBe('| A | B |\n| :--- | ---: |\n| 1 | x \\| y |\n|  |  |\n| 2 |  |');
    expect(texts(editTable(table, { kind: 'row-above', row: 0 }))).toEqual([['A', 'B'], ['', ''], ['1', 'x \\| y'], ['2', '']]);
    expect(texts(editTable(table, { kind: 'row-delete', row: 1 }))).toEqual([['A', 'B'], ['2', '']]);
    expect(texts(editTable(table, { kind: 'row-delete', row: 0 }))).toHaveLength(3);
    expect(texts(editTable(table, { kind: 'column-right', column: 0 }))).toEqual([['A', '', 'B'], ['1', '', 'x \\| y'], ['2', '', '']]);
    expect(texts(editTable(table, { kind: 'column-delete', column: 0 }))).toEqual([['B'], ['x \\| y'], ['']]);
    expect((parseTable(editTable(table, { kind: 'column-left', column: 0 })) as Table).align).toEqual([null, 'left', 'right']);
  });
  it('fills a cell its row did not have', () => {
    expect(texts(editTable(table, { kind: 'cell', row: 2, column: 1, text: 'new' }))[2]).toEqual(['2', 'new']);
  });
  it('keeps a cell on one line, between its pipes', () => {
    expect(escapeCell(' a | b\nc ')).toBe('a \\| b<br>c');
    expect(escapeCell('a \\| b')).toBe('a \\| b');
  });
});
