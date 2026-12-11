import type { TableCell } from '../types/workspace';

export interface PasteTarget {
  section: 'header' | 'body';
  rowIndex: number;
  colIndex: number;
}

// A final record separator terminates the last row. A final field separator
// leaves an empty cell, which must overwrite the corresponding destination.
function readGrid(text: string, separator: string): string[][] | null {
  const grid: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else {
        quoted = false;
        const next = text[i + 1];
        if (next !== undefined && next !== separator && next !== '\n') return null;
      }
    } else if (char === separator) {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      grid.push(row);
      row = [];
      field = '';
    } else if (char === '"' && field === '') {
      quoted = true;
    } else {
      field += char;
    }
  }
  if (quoted) return null;
  if (!text.endsWith('\n')) grid.push([...row, field]);
  return grid;
}

export function parseTabularClipboard(text: string, format: 'auto' | 'csv' = 'auto'): string[][] | null {
  const normalized = text.replace(/\r\n?/g, '\n');
  if (format === 'auto' && !/[\t\n]/.test(normalized)) return null;
  const grid = readGrid(normalized, format === 'csv' ? ',' : '\t');
  if (grid?.some(row => row.length > 1)) return grid;
  // Plain-text spreadsheets normally use tabs. Infer CSV only when multiple
  // records agree on their width, so a comma in ordinary prose stays native.
  if (format === 'auto' && normalized.includes(',') && normalized.includes('\n')) {
    const csv = readGrid(normalized, ',');
    if (csv && csv.length > 1 && csv[0].length > 1 &&
        csv.every(row => row.length === csv[0].length)) return csv;
  }
  return grid && grid.length > 1 ? grid : null;
}

export function cellFromText(text: string): TableCell {
  const value = text.trim();
  if (/^(?:https?:\/\/|(?:[\p{L}\d-]+\.)+[\p{L}]{2,}(?=[:/?#]|$))\S*$/iu.test(value)) {
    try {
      const href = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value).href;
      return { text, href };
    } catch { /* Keep malformed addresses editable as text. */ }
  }
  return { text };
}

export function mergePastedGrid(headers: string[], rows: TableCell[][], target: PasteTarget, grid: string[][]) {
  const firstBodyRow = target.section === 'header' ? -1 : target.rowIndex;
  const existingWidth = rows.reduce((width, row) => Math.max(width, row.length), headers.length);
  const width = grid.reduce((width, row) => Math.max(width, target.colIndex + row.length), existingWidth);
  const nextHeaders = Array.from({ length: width }, (_, c) => headers[c] ?? '');
  const nextRows = Array.from({ length: Math.max(rows.length, firstBodyRow + grid.length) }, (_, r) =>
    Array.from({ length: width }, (_, c) => rows[r]?.[c] ?? { text: '' }));

  grid.forEach((row, dy) => {
    const r = firstBodyRow + dy;
    row.forEach((text, dx) => {
      const c = target.colIndex + dx;
      if (r === -1) nextHeaders[c] = text;
      else nextRows[r][c] = cellFromText(text);
    });
  });
  return { headers: nextHeaders, rows: nextRows };
}
