import { useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { commitImportedBoard, detectAndParseMilanote, importIntoCanvas } from '../../lib/importMilanote';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { control, primary } from './WorkspaceCanvas';

const field = 'dialog-input w-full font-normal';

export function ImportMilanoteModal({ onClose }: { onClose: () => void }) {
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
  const title = customTitle ?? draft?.title ?? '';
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

  return <form className="grid min-w-0 grid-cols-1 gap-4" onSubmit={e => {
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
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <button type="button" className={control + ' shrink-0'} onClick={() => input.current?.click()}><Upload size={15} />上传 .md / .html 文件</button>
      <span className="truncate text-meta text-(--text-secondary)" title={source.filename}>{source.filename || '尚未选择文件'}</span>
      <input ref={input} hidden type="file" accept=".md,.html,.htm" onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void readFile(file);
      }} />
    </div>
    <label className="grid gap-1.5 text-ui font-medium">或直接粘贴 Markdown 内容
      <textarea rows={5} value={source.text} className={field + ' resize-y font-mono'} onChange={e => {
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
    {!current && <label className="grid gap-1.5 text-ui font-medium">目标看板名称
      <input value={source.text.trim() ? title : ''} disabled={!source.text.trim()} className={field}
        onChange={e => setCustomTitle(e.target.value)} />
    </label>}
    <p role="status" className="text-ui tabular-nums text-(--text-secondary) empty:hidden">{reading ? '正在读取文件…'
      : columns || cards ? <>{!current && <strong className="break-words font-semibold">{title} · </strong>}{columns} 个分栏，{cards} 张卡片</>
      : source.filename || source.text.trim() ? '未找到栏目或卡片。' : null}</p>
    {(error || preview.error) && <p role="alert" className="text-ui text-(--accent-danger)">{error || preview.error}</p>}
    <button className={primary + ' justify-self-end'}
      disabled={!ready}>{current ? '导入当前画布' : '导入为新看板'}</button>
  </form>;
}
