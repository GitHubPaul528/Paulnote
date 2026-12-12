import { Link2, Minus, Pencil } from 'lucide-react';
import { memo, useRef, useState, type ClipboardEvent, type FocusEventHandler } from 'react';
import { cellFromText, mergePastedGrid, parseTabularClipboard, type PasteTarget } from '../../lib/tablePaste';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { TableCard as TableData, TableCell } from '../../types/workspace';
import { CardFrame, field, revealTools, toolButton, type CardProps } from './CardFrame';
import { DragFirstField, dragField } from './DragFirstField';
import { webHref } from './LinkCard';
export { cellFromText } from '../../lib/tablePaste';

type Grid = Pick<TableData, 'headers' | 'rows' | 'columnWidths'>;
const MIN_COL_WIDTH = 56;

export function resolvedColumnWidths(card: Pick<TableData, 'headers' | 'rows' | 'width' | 'columnWidths'>): number[] {
  const count = tableHeaders(card).length;
  if (!count) return [];
  const fallback = Math.max(MIN_COL_WIDTH, Math.round(card.width / count));
  return Array.from({ length: count }, (_, i) => {
    const w = card.columnWidths?.[i];
    return typeof w === 'number' && Number.isFinite(w) && w >= MIN_COL_WIDTH ? Math.round(w) : fallback;
  });
}

// Backups may have ragged rows. Preserve cells beyond the last named header.
export function tableHeaders({ headers, rows }: Grid) {
  const count = rows.reduce((max, row) => Math.max(max, row.length), headers.length);
  return Array.from({ length: count }, (_, col) => headers[col] ?? '');
}
function filledRow(row: TableCell[], length: number) {
  return Array.from({ length }, (_, col) => row[col] ?? { text: '' });
}
export function addRow(grid: Grid): Grid {
  const headers = tableHeaders(grid);
  if (!headers.length) headers.push('');
  return { headers, rows: [...grid.rows, filledRow([], headers.length)] };
}
export function addColumn(grid: Grid): Grid {
  const headers = [...tableHeaders(grid), ''];
  const columnWidths = grid.columnWidths ? [...grid.columnWidths, 110] : undefined;
  return { headers, rows: grid.rows.map(row => filledRow(row, headers.length)), ...(columnWidths ? { columnWidths } : {}) };
}
export function deleteRow(grid: Grid, index: number): Grid {
  return { headers: tableHeaders(grid), rows: grid.rows.filter((_, row) => row !== index) };
}
export function deleteColumn(grid: Grid, index: number): Grid {
  const headers = tableHeaders(grid);
  const columnWidths = grid.columnWidths ? grid.columnWidths.filter((_, col) => col !== index) : undefined;
  return { headers: headers.filter((_, col) => col !== index),
    rows: grid.rows.map(row => filledRow(row, headers.length).filter((_, col) => col !== index)),
    ...(columnWidths ? { columnWidths } : {}) };
}
function CellText({ label, value, change, onBlur, autoFocus, placeholder }: {
  label: string; value: string; change: (value: string) => void;
  onBlur?: FocusEventHandler<HTMLInputElement | HTMLTextAreaElement>; autoFocus?: boolean; placeholder?: string;
}) {
  const props = { 'aria-label': label, value, onBlur, autoFocus, placeholder };
  // The link form is already in edit mode when explicitly opened.
  const inputClass = autoFocus ? field : dragField;
  const editor = /[\r\n]/.test(value)
    ? <textarea {...props} rows={2} className={inputClass + ' resize-y'} onChange={e => change(e.target.value)} />
    : <input {...props} className={inputClass} onChange={e => change(e.target.value)} />;
  return autoFocus ? editor : <DragFirstField className="min-w-0 flex-1">{editor}</DragFirstField>;
}

function CellEditor({ cell, label, save, close }: { cell: TableCell; label: string; save: (cell: TableCell) => void; close: () => void }) {
  const [text, setText] = useState(cell.text);
  const [url, setURL] = useState(cell.href ?? '');
  const [error, setError] = useState(false);
  return <form className="grid min-w-0 gap-1" onSubmit={event => {
    event.preventDefault();
    const href = webHref(url);
    if (url.trim() && !href) { setError(true); return; }
    save(href ? { text: text || url, href } : { text });
    close();
  }} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}>
    <CellText autoFocus label={label + '文字'} value={text} change={setText} />
    <input aria-label={label + '网址'} className={field} placeholder="输入或粘贴网址..." value={url} inputMode="url"
      onChange={e => { setURL(e.target.value); setError(false); }} />
    {error && <span role="alert" className="text-xs text-[var(--accent-danger)]">请输入网址</span>}
    <div className="flex flex-wrap gap-1 text-xs"><button className={toolButton}>保存</button>
      <button type="button" className={toolButton} onClick={close}>取消</button></div>
  </form>;
}

function Cell({ cell, label, save, paste }: {
  cell: TableCell; label: string; save: (value: TableCell) => void; paste: (event: ClipboardEvent) => boolean;
}) {
  const [editingLink, setEditingLink] = useState(false);
  const href = cell.href && webHref(cell.href);
  if (editingLink) return <div onPaste={e => { if (paste(e)) setEditingLink(false); }}>
    <CellEditor cell={cell} label={label} save={save} close={() => setEditingLink(false)} />
  </div>;
  return <div className="group/cell flex min-w-0 items-center" onPaste={paste}>
    {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="min-w-0 grow break-all text-[var(--text-link)] underline">{cell.text || cell.href}</a> :
      <CellText label={label} value={cell.text} change={text => save({ text })}
        onBlur={e => {
          const parsed = cellFromText(e.target.value);
          if (parsed.href) save(parsed);
        }} />}
    <button type="button" className={toolButton + ' opacity-0 group-hover/cell:opacity-100 group-focus-within/cell:opacity-100'}
      aria-label={'编辑链接 ' + label} title="编辑链接" onClick={() => setEditingLink(true)}>
      {href ? <Pencil size={11} /> : <Link2 size={11} />}
    </button>
  </div>;
}

export function TableCard({ card, ...frame }: CardProps<TableData>) {
  return <CardFrame card={card} {...frame}>
    <TableContent card={card} />
  </CardFrame>;
}

const TableContent = memo(function TableContent({ card }: { card: TableData }) {
  const headers = tableHeaders(card);
  const update = useWorkspaceStore(state => state.updateCard);
  const [liveWidths, setLiveWidths] = useState<number[] | null>(null);
  const colDrag = useRef<{ col: number; pointer: number; startX: number; baseWidths: number[]; zoom: number } | null>(null);
  const colWidths = liveWidths ?? resolvedColumnWidths(card);
  const totalWidth = colWidths.reduce((sum, w) => sum + w, 0);
  function pasteAt(event: ClipboardEvent, target: PasteTarget) {
    const data = event.clipboardData;
    const csv = data.getData('text/csv');
    const grid = csv ? parseTabularClipboard(csv, 'csv') : parseTabularClipboard(data.getData('text/plain'));
    if (!grid) return false;
    event.preventDefault();
    event.stopPropagation();
    update(card.id, mergePastedGrid(card.headers, card.rows, target, grid));
    useWorkspaceStore.getState().bumpLayoutVersion();
    return true;
  }
  function writeCell(rowIndex: number, col: number, value: TableCell) {
    const rows = card.rows.map((row, index) => {
      if (index !== rowIndex) return row;
      const next = filledRow(row, headers.length);
      next[col] = value;
      return next;
    });
    update(card.id, { rows });
  }
  const cellClass = 'relative border border-[var(--border-table)] px-2 py-1 text-left align-top';
  return <>
    <div className="min-h-6 cursor-grab overflow-x-auto active:cursor-grabbing">
      <table key={headers.length + '/' + card.rows.length}
        className="w-full table-fixed border-collapse bg-[var(--bg-card)] tabular-nums [&_th]:border-t-0 [&_tr>:first-child]:border-l-0 [&_tr>:last-child]:border-r-0 [&_tbody_tr:last-child_td]:border-b-0"
        style={{ width: card.columnWidths || liveWidths ? totalWidth : undefined, minWidth: headers.length * MIN_COL_WIDTH }}>
        <colgroup>{colWidths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
        <thead className="bg-[var(--bg-table-header)]"><tr>{headers.map((header, col) =>
          <th scope="col" key={col} className={cellClass + ' group/header font-medium'}>
            <div className="flex items-center" onPaste={e => pasteAt(e, { section: 'header', rowIndex: 0, colIndex: col })}>
              <CellText label={'表头 ' + (col + 1)} placeholder="表头" value={header}
                change={value => update(card.id, { headers: headers.map((h, i) => i === col ? value : h) })} />
              <button type="button" className={toolButton + ' opacity-0 group-hover/header:opacity-100 group-focus-within/header:opacity-100'}
                aria-label={'删除第 ' + (col + 1) + ' 列'} title="删除列" onClick={() => update(card.id, deleteColumn(card, col))}><Minus size={12} /></button>
            </div>
            <div role="separator" aria-orientation="vertical" aria-label={'调整第 ' + (col + 1) + ' 列宽度'}
              className="absolute inset-y-0 -right-[3px] z-10 w-[6px] touch-none cursor-col-resize transition-colors duration-150 hover:bg-[var(--accent-primary)]/40"
              onPointerDown={e => {
                if (e.button !== 0 || !e.isPrimary) return;
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                const baseWidths = resolvedColumnWidths(card);
                const zoom = useWorkspaceStore.getState().boards[card.boardId]?.viewport.zoom ?? 1;
                colDrag.current = { col, pointer: e.pointerId, startX: e.clientX, baseWidths, zoom };
                setLiveWidths(baseWidths);
              }}
              onPointerMove={e => {
                const drag = colDrag.current;
                if (!drag || drag.pointer !== e.pointerId) return;
                const next = [...drag.baseWidths];
                next[drag.col] = Math.max(MIN_COL_WIDTH, Math.round(drag.baseWidths[drag.col] + (e.clientX - drag.startX) / drag.zoom));
                setLiveWidths(next);
              }}
              onPointerUp={e => {
                const drag = colDrag.current;
                if (!drag || drag.pointer !== e.pointerId) return;
                const next = [...drag.baseWidths];
                next[drag.col] = Math.max(MIN_COL_WIDTH, Math.round(drag.baseWidths[drag.col] + (e.clientX - drag.startX) / drag.zoom));
                colDrag.current = null;
                setLiveWidths(null);
                const nextTotal = next.reduce((sum, w) => sum + w, 0);
                update(card.id, { columnWidths: next, ...(card.columnId === null ? { width: Math.max(160, nextTotal + 2) } : {}) });
                useWorkspaceStore.getState().bumpLayoutVersion();
              }}
              onLostPointerCapture={() => { colDrag.current = null; setLiveWidths(null); }}
              onDoubleClick={e => {
                e.stopPropagation();
                update(card.id, { columnWidths: undefined });
                useWorkspaceStore.getState().bumpLayoutVersion();
              }} />
          </th>)}</tr></thead>
        <tbody>{card.rows.map((row, r) => <tr key={r} className="group/row">
          {headers.map((_, c) => <td className={cellClass} key={c}>
            <Cell cell={row[c] ?? { text: '' }} label={'第 ' + (r + 1) + ' 行第 ' + (c + 1) + ' 列'} save={value => writeCell(r, c, value)}
              paste={e => pasteAt(e, { section: 'body', rowIndex: r, colIndex: c })} />
            {c === 0 && <button type="button" className={toolButton + ' absolute bottom-0 left-0 z-10 min-h-3! min-w-3! bg-[var(--bg-card)] opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100'}
              aria-label={'删除第 ' + (r + 1) + ' 行'} title="删除行" onClick={() => update(card.id, deleteRow(card, r))}><Minus size={10} /></button>}
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <button type="button" className={revealTools + ' ' + toolButton + ' absolute top-full left-0 bg-[var(--bg-card)] px-1 text-xs'}
      onClick={() => update(card.id, addRow(card))}>+ 行</button>
    <button type="button" className={revealTools + ' ' + toolButton + ' absolute top-0 left-full bg-[var(--bg-card)] px-1 text-xs whitespace-nowrap'}
      onClick={() => update(card.id, addColumn(card))}>+ 列</button>
  </>;
});
