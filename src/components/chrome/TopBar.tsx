import { Fragment, useEffect, useState } from 'react';
import { Archive, CircleArrowUp, Check, ChevronRight, CircleAlert, Download, Ellipsis, HelpCircle, PanelsTopLeft, Redo2, Search, Undo2 } from 'lucide-react';
import type { CanvasRef } from '../../hooks/useCanvasViewport';
import { isTypingTarget } from '../../hooks/useKeyboardShortcuts';
import { usePwaInstall, usePwaUpdate } from '../../lib/pwa';
import { ThemeSwitcher } from './ThemeSwitcher';
import { BoardTreePopover } from './BoardTreePopover';
import { ZoomControls } from './ZoomControls';
import { ExportModal } from '../workspace/ExportModal';
import { ShortcutsModal } from '../workspace/ShortcutsModal';
import type { Board, BoardId } from '../../types/workspace';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { boardDisplayTitle, shortcutModifier } from './uiCopy';

export function boardAncestry(boards: Record<BoardId, Board>, active: BoardId): Board[] {
  const path = [];
  const seen = new Set<BoardId>();
  let board: Board | undefined = boards[active];
  while (board && !seen.has(board.id)) {
    seen.add(board.id);
    path.push(board);
    board = board.parentId ? boards[board.parentId] : undefined;
  }
  return path.reverse();
}

const action = 'inline-flex h-8 shrink-0 cursor-pointer disabled:cursor-default motion-safe:transition-colors active:enabled:bg-(--accent-primary-soft) items-center justify-center gap-1.5 rounded-(--radius-control) px-2 text-(--text-secondary) hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary) disabled:opacity-35';

function SaveStatus() {
  const status = useWorkspaceStore(s => s.saveStatus);
  const Icon = status === 'error' ? CircleAlert : status === 'saved' ? Check : Ellipsis;
  const text = { error: '保存失败', saving: '保存中...', saved: '已保存', idle: '正在打开...' }[status];
  return <span role="status" title={text} className={'inline-flex shrink-0 items-center gap-1 px-1 text-meta ' + (status === 'error' ? 'text-(--accent-danger)' : 'text-(--text-muted)')}>
    <Icon size={14} aria-hidden="true" /><span className="max-lg:sr-only">{text}</span>
  </span>;
}

function BoardExport({ boardId }: { boardId: BoardId }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-label="导出" title="导出" aria-haspopup="dialog" onClick={() => setOpen(true)} className={action}>
      <Download size={16} aria-hidden="true" /><span className="hidden lg:inline">导出</span>
    </button>
    {open && <ExportModal boardId={boardId} onClose={() => setOpen(false)} />}
  </>;
}

function isShortcutHelpKey(event: KeyboardEvent) {
  return event.key === '?' || event.key === '？' || (event.shiftKey && event.key === '/');
}

function ActiveBreadcrumb({ board }: { board: Board }) {
  const [draft, setDraft] = useState<string | null>(null);
  function finish() {
    const title = draft?.trim();
    if (title && title !== board.title) useWorkspaceStore.getState().updateBoard(board.id, { title });
    setDraft(null);
  }
  if (draft !== null) {
    return <input autoFocus aria-label="重命名当前看板" value={draft} size={Math.max(2, draft.length)}
      onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)} onBlur={finish}
      className="field-sizing-content h-7 min-w-12 max-w-48 rounded-(--radius-control) bg-(--bg-hover) px-2 text-ui font-semibold text-(--text-primary) outline-1 outline-(--accent-primary)"
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }} />;
  }
  return <button type="button" aria-current="page"
    title={board.id === 'home' ? boardDisplayTitle(board) : `${boardDisplayTitle(board)}（双击重命名）`}
    className={action + ' block max-w-48 truncate font-semibold text-(--text-primary)'}
    onDoubleClick={() => { if (board.id !== 'home') setDraft(board.title); }}>
    {boardDisplayTitle(board)}
  </button>;
}

export function TopBar({ canvasRef, onOpenSearch, onOpenBackup }: {
  canvasRef: CanvasRef; onOpenSearch: () => void; onOpenBackup: () => void;
}) {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const { updateAvailable, showUpdate } = usePwaUpdate();
  const { canInstall, promptInstall } = usePwaInstall();
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.repeat || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (!isShortcutHelpKey(event)) return;
      if (isTypingTarget(event.target) || isTypingTarget(document.activeElement)) return;
      const dialog = document.querySelector('dialog[open]');
      if (dialog && dialog.getAttribute('aria-label') !== '快捷键') return;
      event.preventDefault();
      event.stopPropagation();
      setShortcutsOpen(open => !open);
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
  const boards = useWorkspaceStore(s => s.boards);
  const active = useWorkspaceStore(s => s.activeBoardId);
  const canUndo = useWorkspaceStore(s => s.canUndo());
  const canRedo = useWorkspaceStore(s => s.canRedo());
  const s = useWorkspaceStore.getState();
  const divider = <span aria-hidden="true" className="mx-1.5 hidden h-4 w-px shrink-0 bg-(--border-chrome) md:block" />;
  return <header className="flex h-(--topbar-height) min-w-0 shrink-0 items-center gap-1 border-b border-(--border-chrome) bg-(--bg-chrome) px-2 text-ui sm:gap-3 sm:px-4">
    <span aria-label="Paulnote" className="flex shrink-0 items-center gap-2 font-semibold"><PanelsTopLeft size={19} aria-hidden="true" /><span className="hidden sm:inline">Paulnote</span></span>
    <BoardTreePopover />
    <nav aria-label="看板路径" className="flex min-w-14 flex-1 items-center gap-1 overflow-x-auto">
      {boardAncestry(boards, active).map((board, i) => <Fragment key={board.id}>
        {i > 0 && <ChevronRight size={13} className="shrink-0 text-(--text-muted)" aria-hidden="true" />}
        {board.id === active
          ? <ActiveBreadcrumb key={board.id} board={board} />
          : <button type="button" title={boardDisplayTitle(board)}
              className={action + ' block max-w-48 truncate'} onClick={() => s.navigateToBoard(board.id)}>{boardDisplayTitle(board)}</button>}
      </Fragment>)}
    </nav>
    {updateAvailable && <button type="button" title="查看更新内容" aria-label="查看更新内容" aria-haspopup="dialog"
      onClick={showUpdate} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-(--accent-primary-soft) text-(--accent-primary) hover:outline focus-visible:outline-2">
      <CircleArrowUp size={18} aria-hidden="true" />
    </button>}
    <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto py-1">
      <SaveStatus />
      {divider}
      <button type="button" aria-label="撤销" title="撤销" disabled={!canUndo} onClick={s.undo} className={action}><Undo2 size={16} /></button>
      <button type="button" aria-label="重做" title="重做" disabled={!canRedo} onClick={s.redo} className={action}><Redo2 size={16} /></button>
      {divider}
      <button type="button" aria-label="搜索" title={'搜索 (' + shortcutModifier + 'K)'} onClick={onOpenSearch} className={action + ' sm:mr-1.5 sm:bg-(--bg-column-slot)'}>
        <Search size={16} aria-hidden="true" /><span className="hidden lg:inline">搜索</span>
        <kbd className="hidden items-center rounded border border-(--border-chrome) bg-(--bg-column-slot) px-1 py-0.5 font-sans text-meta text-(--text-muted) sm:inline-flex">{shortcutModifier}K</kbd>
      </button>
      <button type="button" aria-label="备份" title="备份" aria-haspopup="dialog" onClick={onOpenBackup} className={action}>
        <Archive size={16} aria-hidden="true" /><span className="hidden lg:inline">备份</span>
      </button>
      <BoardExport key={active} boardId={active} />
      {divider}
      <ZoomControls canvasRef={canvasRef} />
      <ThemeSwitcher />
      <button type="button" aria-label="快捷键" title="快捷键" aria-haspopup="dialog" aria-expanded={shortcutsOpen}
        onClick={() => setShortcutsOpen(true)} className={action}><HelpCircle size={16} /></button>
      {shortcutsOpen && <ShortcutsModal onClose={() => setShortcutsOpen(false)} />}
      {canInstall && <button type="button" aria-label="安装应用" title="安装应用" onClick={promptInstall} className={action}>
        <Download size={15} aria-hidden="true" /><span className="hidden sm:inline">安装应用</span>
      </button>}
    </div>
  </header>;
}
