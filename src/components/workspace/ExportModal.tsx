import { useMemo, useState } from 'react';
import { downloadBlob, exportBoardToMarkdown, exportBoardToPng } from '../../lib/exportBoard';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { BoardId } from '../../types/workspace';
import { control, WorkspaceDialog } from './WorkspaceCanvas';

export function ExportModal({ boardId, onClose }: { boardId: BoardId; onClose: () => void }) {
  const boards = useWorkspaceStore(s => s.boards);
  const cards = useWorkspaceStore(s => s.cards);
  const lines = useWorkspaceStore(s => s.lines);
  const [format, setFormat] = useState<'Markdown' | '高清 PNG 图片'>('Markdown');
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const entities = useMemo(() => ({ boards, cards, lines }), [boards, cards, lines]);
  const markdown = useMemo(() => exportBoardToMarkdown(boardId, entities), [boardId, entities]);

  async function copy() {
    setError('');
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(markdown);
    } catch {
      setError('无法使用剪贴板，请在预览中手动复制。');
    }
  }

  async function download() {
    setError('');
    setBusy(true);
    try {
      const png = format === '高清 PNG 图片';
      const blob = png ? await exportBoardToPng(boardId, entities) : new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
      downloadBlob(blob, boards[boardId].title + (png ? '.png' : '.md'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '下载失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  return <WorkspaceDialog title="导出看板" busy={busy} onClose={onClose}>
    <fieldset disabled={busy} className="mb-4 flex gap-1 border-b border-(--border-chrome)">
      <legend className="sr-only">导出格式</legend>
      {(['Markdown', '高清 PNG 图片'] as const).map(option =>
        <label key={option} className="cursor-pointer">
          <input type="radio" name="export-format" className="peer sr-only" checked={format === option}
            data-dialog-focus={format === option ? true : undefined}
            onChange={() => { setFormat(option); setError(''); }} />
          <span className="block border-b-2 border-transparent px-3 py-2 text-sm text-(--text-secondary) peer-checked:border-(--accent-primary) peer-checked:text-(--text-primary) peer-focus-visible:outline-2 peer-focus-visible:outline-(--accent-primary)">{option}</span>
        </label>)}
    </fieldset>
    {format === 'Markdown' ? <>
      <textarea aria-label="Markdown 预览" readOnly value={markdown} spellCheck={false}
        className="block h-56 w-full resize-y rounded-(--radius-control) border border-(--border-card) bg-(--bg-column-slot) p-3 font-mono text-sm" />
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className={control} onClick={copy} aria-live="polite">{copied === markdown ? '已复制' : '复制 Markdown'}</button>
        <button type="button" className={control} onClick={download}>下载 .md</button>
      </div>
    </> : <>
      <p className="text-sm text-(--text-secondary)">保存完整看板版式，包括图片和连线。</p>
      <div className="mt-4 flex justify-end">
        <button type="button" className={control} disabled={busy} aria-live="polite" onClick={download}>
          {busy ? '正在生成图片…' : '下载高清 PNG (2x)'}
        </button>
      </div>
    </>}
    {error && <p role="alert" className="mt-3 text-sm text-(--accent-danger)">{error}</p>}
  </WorkspaceDialog>;
}
