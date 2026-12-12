import { Copy, Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import { downloadBlob, exportBoardToMarkdown, exportBoardToPng } from '../../lib/exportBoard';
import { exportMarkdownBundle } from '../../lib/exportMarkdownBundle';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { BoardId } from '../../types/workspace';
import { control, primary, WorkspaceDialog } from './WorkspaceCanvas';

const formats = ['Markdown', 'Markdown 与附件 (.zip)', '高清 PNG 图片'] as const;

export function ExportModal({ boardId, onClose }: { boardId: BoardId; onClose: () => void }) {
  const boards = useWorkspaceStore(s => s.boards);
  const cards = useWorkspaceStore(s => s.cards);
  const lines = useWorkspaceStore(s => s.lines);
  const [format, setFormat] = useState<typeof formats[number]>('Markdown');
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
      const title = boards[boardId].title;
      switch (format) {
        case 'Markdown':
          downloadBlob(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), title + '.md');
          break;
        case 'Markdown 与附件 (.zip)':
          downloadBlob(await exportMarkdownBundle(boardId, entities), (title.trim() || '看板') + '.zip');
          break;
        case '高清 PNG 图片':
          downloadBlob(await exportBoardToPng(boardId, entities), title + '.png');
          break;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '下载失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  return <WorkspaceDialog title="导出看板" icon={Download} busy={busy} onClose={onClose}>
    <fieldset disabled={busy} className="option-strip mb-5 flex-col sm:flex-row">
      <legend className="sr-only">导出格式</legend>
      {formats.map(option =>
        <label key={option} className="relative grow cursor-pointer">
          <input type="radio" name="export-format" className="sr-only" checked={format === option}
            data-dialog-focus={format === option ? true : undefined}
            onChange={() => { setFormat(option); setError(''); }} />
          <span className="option-tab">{option}</span>
        </label>)}
    </fieldset>
    {format === 'Markdown' && <>
      <textarea aria-label="Markdown 预览" readOnly value={markdown} spellCheck={false}
        className="dialog-input block h-[min(34dvh,18rem)] w-full resize-y font-mono leading-relaxed" />
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" className={control} onClick={copy} aria-live="polite"><Copy size={15} aria-hidden="true" />{copied === markdown ? '已复制' : '复制 Markdown'}</button>
        <button type="button" className={primary} onClick={download}><Download size={15} aria-hidden="true" />下载 .md</button>
      </div>
    </>}
    {format === 'Markdown 与附件 (.zip)' && <>
      <details className="rounded-lg bg-(--bg-column-slot) p-4 text-body text-(--text-secondary)">
        <summary className="cursor-pointer focus-visible:outline-(--accent-primary)">附件包包含什么？</summary>
        <p className="mt-2">解压后打开 Markdown 文件即可阅读。assets 文件夹保存原图和本地音视频。需要保留看板布局、连线和图片上的笔迹时，请选择高清 PNG 图片。</p>
      </details>
      <div className="mt-5 flex justify-end">
        <button type="button" className={primary} disabled={busy} aria-live="polite" onClick={download}>
          <Download size={15} aria-hidden="true" />
          {busy ? '正在打包附件…' : '下载附件包 (.zip)'}
        </button>
      </div>
    </>}
    {format === '高清 PNG 图片' && <>
      <p className="rounded-lg bg-(--bg-column-slot) p-4 text-body text-(--text-secondary)">保存完整看板版式，包括图片和连线。</p>
      <div className="mt-5 flex justify-end">
        <button type="button" className={primary} disabled={busy} aria-live="polite" onClick={download}>
          <Download size={15} aria-hidden="true" />
          {busy ? '正在生成图片…' : '下载高清 PNG (2x)'}
        </button>
      </div>
    </>}
    {error && <p role="alert" className="mt-3 wrap-anywhere text-ui text-(--accent-danger)">{error}</p>}
  </WorkspaceDialog>;
}
