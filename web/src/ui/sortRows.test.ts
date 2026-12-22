import { describe, expect, it } from 'vitest';
import { sortRows } from './sortRows.js';

interface Row {
  name: string;
  size: number | null;
}

const rows: Row[] = [
  { name: 'b10', size: 10 },
  { name: 'b2', size: null },
  { name: 'A1', size: 2 },
  { name: 'c', size: 10 },
];

describe('sortRows', () => {
  it('sorts numbers as numbers, both ways', () => {
    expect(sortRows(rows, (r) => r.size, 'asc').map((r) => r.name)).toEqual(['A1', 'b10', 'c', 'b2']);
    expect(sortRows(rows, (r) => r.size, 'desc').map((r) => r.name)).toEqual(['b10', 'c', 'A1', 'b2']);
  });
  it('puts empty values last in both directions', () => {
    expect(sortRows(rows, (r) => r.size, 'asc').at(-1)?.name).toBe('b2');
    expect(sortRows(rows, (r) => r.size, 'desc').at(-1)?.name).toBe('b2');
  });
  it('sorts text without case and with numbers in order', () => {
    expect(sortRows(rows, (r) => r.name, 'asc').map((r) => r.name)).toEqual(['A1', 'b2', 'b10', 'c']);
  });
  it('is stable for equal values and does not change the input', () => {
    const copy = [...rows];
    expect(sortRows(rows, (r) => r.size, 'asc').slice(1, 3).map((r) => r.name)).toEqual(['b10', 'c']);
    expect(rows).toEqual(copy);
  });
});
