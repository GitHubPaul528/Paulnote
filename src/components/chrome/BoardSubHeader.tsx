import { useState } from 'react';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Board } from '../../types/workspace';
import { boardDisplayTitle } from './uiCopy';

function BoardTitle({ board }: { board: Board }) {
  const [draft, setDraft] = useState<string | null>(null);
  function finish() {
    const title = draft?.trim();
    const next = board.id === 'home' && board.title === 'Home' && title === '首页' ? board.title : title;
    if (next && next !== board.title) useWorkspaceStore.getState().updateBoard(board.id, { title: next });
    setDraft(null);
  }
  return draft === null
    ? <button type="button" title="重命名看板" className="max-w-full truncate rounded-(--radius-control) px-2 hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary)"
        onClick={() => setDraft(boardDisplayTitle(board))}>{boardDisplayTitle(board)}</button>
    : <input autoFocus aria-label="看板标题" value={draft} size={Math.max(1, draft.length)}
        onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)} onBlur={finish}
        className="field-sizing-content min-w-12 max-w-full rounded-(--radius-control) bg-(--bg-hover) px-2 text-center outline-1 outline-(--accent-primary)"
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') setDraft(null);
        }} />;
}

export function BoardSubHeader() {
  const board = useWorkspaceStore(s => s.boards[s.activeBoardId]);
  return <div className="flex h-(--subbar-height) shrink-0 items-center justify-center border-b border-(--border-chrome) bg-(--bg-chrome) px-4">
    <div className="flex min-w-0 max-w-[320px] items-center justify-center text-[18px] font-semibold tracking-[-0.015em]">
      {board && <BoardTitle key={board.id} board={board} />}
    </div>
  </div>;
}
