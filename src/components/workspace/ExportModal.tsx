import { Copy, Download, FileArchive, Image } from 'lucide-react';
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

  const isMarkdown = format === 'Markdown';
  const isZip = format === 'Markdown 与附件 (.zip)';
  const FormatIcon = isZip ? FileArchive : Image;
  const downloadLabel = isMarkdown ? '下载 .md'
    : isZip ? (busy ? '正在打包附件…' : '下载附件包 (.zip)')
    : (busy ? '正在生成图片…' : '下载高清 PNG (2x)');

  return <WorkspaceDialog title="导出看板" icon={Download} busy={busy} onClose={onClose}>
    <div className="grid h-[min(25.25rem,calc(86dvh-6.25rem))] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 sm:gap-5">
      <fieldset disabled={busy} className="option-strip grid grid-cols-[1fr_1.6fr_1.2fr]">
        <legend className="sr-only">导出格式</legend>
        {formats.map(option =>
          <label key={option} className="relative min-w-0 cursor-pointer">
            <input type="radio" name="export-format" className="sr-only" checked={format === option}
              data-dialog-focus={format === option ? true : undefined}
              onChange={() => { setFormat(option); setError(''); }} />
            <span className="option-tab h-full px-1 max-sm:text-meta">
              <span>{option === 'Markdown 与附件 (.zip)' ? <><span className="hidden sm:inline">Markdown 与</span>附件 (.zip)</>
                : option === '高清 PNG 图片' ? <>高清 PNG<span className="hidden sm:inline"> 图片</span></> : option}</span>
            </span>
          </label>)}
      </fieldset>
      <div className="flex min-h-0 flex-col gap-2">
        {isMarkdown
          ? <textarea aria-label="Markdown 预览" readOnly value={markdown} spellCheck={false}
              className="dialog-input min-h-0 w-full flex-1 resize-none font-mono leading-relaxed" />
          : <div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-lg border border-(--border-chrome) bg-(--bg-column-slot) p-4">
              <div className="m-auto max-w-80 text-center">
                <FormatIcon size={30} strokeWidth={1.5} aria-hidden="true" className="mx-auto mb-2 text-(--text-secondary) max-[450px]:hidden" />
                <p className="mb-2 truncate font-medium">{boards[boardId].title.trim() || '看板'}{isZip ? '.zip' : '.png'}</p>
                <p className="text-body text-(--text-secondary)">{isZip
                  ? '解压后打开 Markdown 文件即可阅读。assets 文件夹保存原图和本地音视频。需要保留看板布局、连线和图片上的笔迹时，请选择高清 PNG 图片。'
                  : '保存完整看板版式，包括图片和连线。'}</p>
              </div>
            </div>}
        {error && <p role="alert" className="max-h-[40%] overflow-y-auto wrap-anywhere text-ui text-(--accent-danger)">{error}</p>}
      </div>
      <footer className="flex justify-end gap-2">
        {isMarkdown && <button type="button" className={control + ' max-sm:px-2'} aria-label="复制 Markdown" onClick={copy} aria-live="polite">
          <Copy size={15} aria-hidden="true" />{copied === markdown ? '已复制' : <span>复制<span className="hidden sm:inline"> Markdown</span></span>}
        </button>}
        <button type="button" className={primary + ' w-44 max-sm:px-2'} disabled={busy} aria-live="polite" onClick={download}>
          <Download size={15} aria-hidden="true" />{downloadLabel}
        </button>
      </footer>
    </div>
  </WorkspaceDialog>;
}
