import { useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { commitImportedBoard, detectAndParseMilanote } from '../../lib/importMilanote';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { control } from './WorkspaceCanvas';

const field = 'w-full rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-card) px-3 py-2 text-ui focus-visible:outline-(--accent-primary)';

export function ImportMilanoteModal({ onClose }: { onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const [source, setSource] = useState({ text: '', filename: '' });
  const [customTitle, setCustomTitle] = useState<string | null>(null);
  const [mergeParagraphs, setMergeParagraphs] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const preview = useMemo(() => {
    try { return { draft: detectAndParseMilanote(source.text, source.filename, { mergeParagraphs }) }; }
    catch { return { error: '无法读取看板结构。' }; }
  }, [source, mergeParagraphs]);
  const draft = preview.draft;
  const title = customTitle ?? draft?.title ?? '';
  const columns = draft?.columns.length ?? 0;
  const cards = draft ? draft.columns.reduce((n, column) => n + column.items.length, draft.freeItems.length) : 0;
  const ready = Boolean(!reading && draft && title.trim() && (columns || cards));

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

  return <form className="grid gap-4" onSubmit={e => {
    e.preventDefault();
    if (!ready || !draft) return;
    try {
      commitImportedBoard({ ...draft, title: title.trim() }, useWorkspaceStore.getState().activeBoardId);
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : '导入失败。'); }
  }}>
    <div className="flex min-w-0 items-center gap-2">
      <button type="button" className={control + ' shrink-0'} onClick={() => input.current?.click()}><Upload size={15} />上传 .md / .html 文件</button>
      <span className="truncate text-meta text-(--text-secondary)" title={source.filename}>{source.filename || '尚未选择文件'}</span>
      <input ref={input} hidden type="file" accept=".md,.html,.htm" onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void readFile(file);
      }} />
    </div>
    <label className="grid gap-1.5 text-ui font-medium">或直接粘贴 Markdown 内容
      <textarea rows={5} value={source.text} className={field + ' resize-y font-normal'} onChange={e => {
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
    <label className="grid gap-1.5 text-ui font-medium">目标看板名称
      <input value={source.text.trim() ? title : ''} disabled={!source.text.trim()} className={field}
        onChange={e => setCustomTitle(e.target.value)} />
    </label>
    <p role="status" className="text-ui tabular-nums text-(--text-secondary)">{reading ? '正在读取文件…'
      : columns || cards ? <><strong className="break-words font-semibold">{title}</strong> · {columns} 个栏目，{cards} 张卡片</>
      : source.filename || source.text.trim() ? '未找到栏目或卡片。' : null}</p>
    {(error || preview.error) && <p role="alert" className="text-ui text-(--accent-danger)">{error || preview.error}</p>}
    <button className={control + ' justify-self-end bg-(--accent-primary) text-(--bg-card) enabled:hover:bg-(--accent-primary)/90'}
      disabled={!ready}>导入为新看板</button>
  </form>;
}
