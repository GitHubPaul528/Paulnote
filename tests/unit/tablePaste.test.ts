import { describe, expect, it } from 'vitest';
import { mergePastedGrid, parseTabularClipboard } from '../../src/lib/tablePaste';

describe('parseTabularClipboard', () => {
  it.each(['plain text', '', 'one, two', 'one\r\n', 'https://example.org'])(
    'leaves single-cell clipboard text %j to the native editor', text => {
      expect(parseTabularClipboard(text)).toBeNull();
    });

  it.each(['\r\n', '\n'])('reads spreadsheet records separated by %j', newline => {
    expect(parseTabularClipboard(['Name\tScore', 'Lee\t08', 'Lin\t', ''].join(newline)))
      .toEqual([['Name', 'Score'], ['Lee', '08'], ['Lin', '']]);
  });

  it('decodes escaped quotes and embedded tabs and newlines without splitting the cell', () => {
    expect(parseTabularClipboard('"She said ""yes""\r\nagain"\t"A\tB"\r\n2\t3'))
      .toEqual([['She said "yes"\nagain', 'A\tB'], ['2', '3']]);
  });

  it('preserves blank rows, trailing columns and whitespace', () => {
    expect(parseTabularClipboard(' x \n\nlast\n')).toEqual([[' x '], [''], ['last']]);
    expect(parseTabularClipboard('\t\t')).toEqual([['', '', '']]);
  });

  it('recognizes multi-row CSV and explicit single-row CSV while preferring tabs in TSV', () => {
    expect(parseTabularClipboard('Name,Note\r\nA,"red,\r\nblue"\r\n'))
      .toEqual([['Name', 'Note'], ['A', 'red,\nblue']]);
    expect(parseTabularClipboard('a,"b,c"', 'csv')).toEqual([['a', 'b,c']]);
    expect(parseTabularClipboard('a,b\tc\nx,y\tz')).toEqual([['a,b', 'c'], ['x,y', 'z']]);
  });
});

describe('mergePastedGrid', () => {
  it('expands both axes from a body offset and preserves existing ragged cells and input values', () => {
    const headers = ['Name'];
    const rows = [[{ text: 'Old', href: 'https://example.org/' }, { text: 'extra' }], [{ text: 'Keep' }]];
    const grid = [['A', 'B'], ['C', '']];
    const before = structuredClone({ headers, rows, grid });
    const merged = mergePastedGrid(headers, rows, { section: 'body', rowIndex: 1, colIndex: 1 }, grid);
    expect(merged).toEqual({
      headers: ['Name', '', ''],
      rows: [[...rows[0], { text: '' }], [{ text: 'Keep' }, { text: 'A' }, { text: 'B' }],
        [{ text: '' }, { text: 'C' }, { text: '' }]],
    });
    expect({ headers, rows, grid }).toEqual(before);
  });

  it('writes the first header record into labels and subsequent records into body row zero', () => {
    const merged = mergePastedGrid(['ID', 'Old'], [[{ text: '01' }]],
      { section: 'header', rowIndex: 0, colIndex: 1 }, [['Place', 'Rank'], ['Oslo', '2'], ['Lima', '1']]);
    expect(merged.headers).toEqual(['ID', 'Place', 'Rank']);
    expect(merged.rows.map(row => row.map(cell => cell.text))).toEqual([['01', 'Oslo', '2'], ['', 'Lima', '1']]);
    expect(mergePastedGrid([], [], { section: 'header', rowIndex: 0, colIndex: 0 }, [['A', 'B']]).rows).toEqual([]);
  });

  it('links web addresses, clears overwritten links and leaves invalid URLs as text', () => {
    const { rows } = mergePastedGrid([], [[{ text: 'old', href: 'https://old.example' }]],
      { section: 'body', rowIndex: 0, colIndex: 0 }, [
        ['plain', ' https://example.org/a ', 'HTTP://EXAMPLE.ORG', 'https://', 'javascript:alert(1)'],
      ]);
    expect(rows[0]).toEqual([
      { text: 'plain' }, { text: ' https://example.org/a ', href: 'https://example.org/a' },
      { text: 'HTTP://EXAMPLE.ORG', href: 'http://example.org/' }, { text: 'https://' }, { text: 'javascript:alert(1)' },
    ]);
  });
});
