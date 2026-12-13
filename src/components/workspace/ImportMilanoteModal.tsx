import { useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { commitImportedBoard, detectAndParseMilanote, importIntoCanvas } from '../../lib/importMilanote';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { boardDisplayTitle } from '../chrome/uiCopy';
import { control, primary } from './WorkspaceCanvas';

const field = 'dialog-input w-full font-normal';

export function ImportMilanoteModal({ onClose }: { onClose: () => void }) {
  const boardName = useWorkspaceStore(s => boardDisplayTitle(s.boards[s.activeBoardId]));
  const input = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const [source, setSource] = useState({ text: '', filename: '' });
  const [current, setCurrent] = useState(true);
  const [customTitle, setCustomTitle] = useState<string | null>(null);
  const [mergeParagraphs, setMergeParagraphs] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const preview = useMemo(() => {
    try { return { draft: detectAndParseMilanote(source.text, source.filename, { mergeParagraphs, retainHeadings: current }) }; }
    catch { return { error: '无法读取看板结构。' }; }
  }, [source, mergeParagraphs, current]);
  const draft = preview.draft;
  const title = customTitle ?? (source.text.trim() ? draft?.title ?? '' : '');
  const columns = draft?.columns.length ?? 0;
  const cards = draft ? draft.columns.reduce((n, column) => n + column.items.length, draft.freeItems.length) : 0;
  const ready = Boolean(!reading && draft && (current || title.trim()) && (columns || cards));

  async function readFile(file: File) {
    const current = ++revision.current;
    setSource({ text: '', filename: '' });
    setCustomTitle(null);
    setError('');
    if (!/\.(md|html?)$/i.test(file.name)) {
      setReading(false);
      setError('请选择 .md、.html 或 .htm 文件。');
      return;
    }
    setReading(true);
    try {
      const text = await file.text();
      if (current === revision.current) setSource({ text, filename: file.name });
    } catch {
      if (current === revision.current) setError('无法读取此文件。');
    } finally {
      if (current === revision.current) setReading(false);
    }
  }

  return <form className="grid h-full min-w-0 grid-cols-1 grid-rows-[minmax(0,1fr)_auto]" onSubmit={e => {
    e.preventDefault();
    if (!ready || !draft) return;
    try {
      if (current) {
        const canvas = document.querySelector<HTMLElement>('[data-canvas-root]');
        if (!canvas) throw new Error('当前画布不可用。');
        importIntoCanvas(draft, canvas);
      } else commitImportedBoard({ ...draft, title: title.trim() }, useWorkspaceStore.getState().activeBoardId);
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : '导入失败。'); }
  }}>
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-1 pb-3">
      <h3 className="text-ui font-semibold">导入 Markdown / HTML</h3>
      <div className="flex min-w-0 items-center gap-2">
        <button type="button" className={control + ' shrink-0'} onClick={() => input.current?.click()}><Upload size={15} />选择 .md / .html 文件</button>
        <span className="truncate text-meta text-(--text-secondary)" title={source.filename}>{source.filename || '尚未选择文件'}</span>
        <input ref={input} hidden type="file" accept=".md,.html,.htm" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void readFile(file);
        }} />
      </div>
      <label className="grid gap-1.5 text-ui font-medium">或直接粘贴 Markdown 内容
        <textarea rows={6} value={source.text} className={field + ' resize-none font-mono'} onChange={e => {
          revision.current++;
          setReading(false);
          setError('');
          setSource({ text: e.target.value, filename: '' });
        }} />
      </label>
      <label className="flex items-center gap-2 text-ui font-medium">
        <input type="checkbox" checked={mergeParagraphs} className="size-3.5 shrink-0 cursor-pointer accent-[var(--accent-primary)]"
          onChange={e => setMergeParagraphs(e.target.checked)} />
        合并连续段落为单张卡片
      </label>
      <div role="group" aria-label="导入位置" className="option-strip">
        <button type="button" className="option-tab flex-1" aria-pressed={current} onClick={() => setCurrent(true)}>当前画布</button>
        <button type="button" className="option-tab flex-1" aria-pressed={!current} onClick={() => setCurrent(false)}>新建看板</button>
      </div>
      <label className="flex items-center gap-3 text-ui font-medium">
        <span className="shrink-0">看板名称</span>
        <input value={current ? boardName : title} readOnly={current} placeholder="输入新看板名称"
          className={field + ' truncate read-only:text-(--text-secondary)'}
          onChange={e => setCustomTitle(e.target.value)} />
      </label>
    </div>
    <footer className="flex items-center justify-between gap-3 border-t border-(--border-chrome) px-1 pt-3">
      {error || preview.error
        ? <p role="alert" className="text-caption text-(--accent-danger)">{error || preview.error}</p>
        : <p role="status" className="text-caption tabular-nums text-(--text-secondary)">{reading ? '正在读取文件…'
          : columns || cards ? <>{columns} 个分栏，{cards} 张卡片</>
          : source.filename || source.text.trim() ? '未找到栏目或卡片。' : null}</p>}
      <button type="submit" className={primary + ' w-24 shrink-0'} disabled={!ready}>导入</button>
    </footer>
  </form>;
}
