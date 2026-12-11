import { describe, expect, it } from 'vitest';
import { formatNoteText } from '../../src/components/cards/NoteCard';
import { linkDisplay, webHref } from '../../src/components/cards/LinkCard';
import { addItem, editItem, removeItem } from '../../src/components/cards/TodoCard';
import { addRow, addColumn, deleteRow, deleteColumn, cellFromText } from '../../src/components/cards/TableCard';

describe('portable note markup', () => {
  it('escapes literal text and combines bold, heading color and highlight', () => {
    expect(formatNoteText('<b>&', { bold: true, color: 'blue', hl: 'black' }))
      .toBe('<span data-color="blue" data-hl="black"><strong>&lt;b&gt;&amp;</strong></span>');
  });
  it('leaves default and empty runs free of markup', () => {
    expect(formatNoteText('plain', { color: 'default' })).toBe('plain');
    expect(formatNoteText('', { hl: 'cyan' })).toBe('');
  });
  it('keeps separate highlight and text-color presets', () => {
    expect(formatNoteText('a', { hl: 'yellow' })).toBe('<span data-hl="yellow">a</span>');
    expect(formatNoteText('b', { color: 'muted' })).toBe('<span data-color="muted">b</span>');
  });
});

describe('link presentation', () => {
  it('derives a clickable URL, host, fallback title and origin favicon', () => {
    expect(linkDisplay({ url: 'example.org/path', title: ' ', faviconUrl: null })).toEqual({
      href: 'https://example.org/path', hostname: 'example.org', title: 'example.org', favicon: 'https://example.org/favicon.ico',
    });
  });
  it('preserves a custom title and favicon', () => {
    expect(linkDisplay({ url: 'https://example.org', title: 'Research', faviconUrl: '/icon.png' }))
      .toMatchObject({ title: 'Research', favicon: '/icon.png' });
  });
  it('allows a text/globe fallback for malformed URLs', () => {
    expect(linkDisplay({ url: 'bad host', title: '', faviconUrl: null }))
      .toEqual({ href: undefined, hostname: 'bad host', title: 'bad host', favicon: null });
    expect(webHref('javascript:alert(1)')).toBeUndefined();
    expect(webHref('file:///private')).toBeUndefined();
  });
});

describe('checklist edits', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ id: String(i), text: String(i), done: false }));
  it('inserts below an item without changing existing IDs', () => {
    const next = addItem(items, 30, 'new');
    expect(next.slice(30, 33).map(i => i.id)).toEqual(['30', 'new', '31']);
    expect(next[31]).toEqual({ id: 'new', text: '', done: false });
    expect(items).toHaveLength(40);
  });
  it('edits only the chosen item and preserves its independent flags', () => {
    const bold = editItem(items, '10', { bold: true });
    const done = editItem(bold, '10', { done: true });
    expect(done[10]).toEqual({ id: '10', text: '10', bold: true, done: true });
    expect(done[11]).toBe(items[11]);
    expect(items[10].done).toBe(false);
  });
  it('removes an empty item and supports creating the first item again', () => {
    const only = addItem([], -1, 'first');
    expect(removeItem(only, 'first')).toEqual([]);
    expect(removeItem(items, '10').slice(9, 11).map(i => i.id)).toEqual(['9', '11']);
  });
});

describe('table edits', () => {
  const link = { text: 'Details', href: 'https://example.org' };
  const table = { headers: ['Name', 'Source'], rows: [[{ text: 'A' }, link]] };
  it('adds a full row and extends every row with independent empty cells', () => {
    const next = addColumn(addRow(table));
    expect(next.headers).toEqual(['Name', 'Source', '']);
    expect(next.rows[1]).toEqual([{ text: '' }, { text: '' }, { text: '' }]);
    expect(next.rows[1][0]).not.toBe(next.rows[1][1]);
    expect(next.rows[0][1]).toBe(link);
  });
  it('deletes matching cells, preserving unrelated links and the original table', () => {
    expect(deleteColumn(table, 0)).toEqual({ headers: ['Source'], rows: [[link]] });
    expect(deleteRow(table, 0)).toEqual({ headers: table.headers, rows: [] });
    expect(table.rows[0]).toHaveLength(2);
  });
  it('can rebuild an empty grid and retains unnamed cells from older backups', () => {
    expect(addRow({ headers: [], rows: [] })).toEqual({ headers: [''], rows: [[{ text: '' }]] });
    const ragged = addColumn({ headers: [], rows: [[link], []] });
    expect(ragged).toEqual({ headers: ['', ''], rows: [[link, { text: '' }], [{ text: '' }, { text: '' }]] });
  });
  it('converts a complete web address to a link and keeps ordinary cell values intact', () => {
    expect(cellFromText('example.org/path')).toEqual({ text: 'example.org/path', href: 'https://example.org/path' });
    for (const text of ['3.14', 'see example.org', '2026/12/10', 'file:///x']) expect(cellFromText(text)).toEqual({ text });
  });
});
