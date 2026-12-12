import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  copyCardsToClipboard, hasCopiedCards, pasteCardsToBoard, subscribeCardClipboard,
} from '../../lib/cardClipboard';
import { canCopyCard } from '../../lib/cardCopies';
import { snapToGrid, type Point } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card, CardId, CardType } from '../../types/workspace';

export interface ContextMenuRequest {
  x: number;
  y: number;
  world: Point;
  cardId: CardId | null;
}

const creators = [
  ['note', '新建笔记'],
  ['link', '新建链接'],
  ['todo', '新建待办'],
  ['table', '新建表格'],
  ['document', '新建文档'],
  ['heading', '新建大标题'],
  ['color', '新建色卡'],
  ['media', '新建音视频'],
  ['sketch', '新建手绘'],
  ['column', '新建分栏'],
  ['board', '新建子看板'],
] as const satisfies ReadonlyArray<readonly [CardType, string]>;

function Item({ label, shortcut, danger, disabled, onSelect }: {
  label: string; shortcut?: string; danger?: boolean; disabled?: boolean; onSelect: () => void;
}) {
  return <button type="button" role="menuitem" disabled={disabled} onClick={onSelect}
    className="flex w-full cursor-pointer items-center justify-between gap-6 rounded-(--radius-control) px-2.5 py-1.5 text-left text-[13.5px] leading-[1.4] text-(--text-primary) hover:bg-(--bg-hover) focus-visible:outline-2 focus-visible:outline-(--accent-primary) disabled:cursor-default disabled:text-(--text-muted) disabled:hover:bg-transparent">
    <span className={danger && !disabled ? 'text-(--accent-danger)' : undefined}>{label}</span>
    {shortcut && <span className="shrink-0 text-xs text-(--text-muted)">{shortcut}</span>}
  </button>;
}

function contentIds(ids: readonly CardId[], cards: Record<CardId, Card>) {
  return ids.filter(id => {
    const card = cards[id];
    return card !== undefined && card.type !== 'board' && card.type !== 'column';
  });
}

export function ContextMenu({ request, onClose, onFitToContent }: {
  request: ContextMenuRequest;
  onClose: () => void;
  onFitToContent: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cards = useWorkspaceStore(state => state.cards);
  const selectedIds = useWorkspaceStore(state => state.selectedCardIds);
  const canPaste = useSyncExternalStore(subscribeCardClipboard, hasCopiedCards, () => false);
  const card = request.cardId ? cards[request.cardId] : undefined;

  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const place = () => {
      const margin = 8;
      const left = Math.min(Math.max(request.x, margin), Math.max(margin, window.innerWidth - menu.offsetWidth - margin));
      const top = Math.min(Math.max(request.y, margin), Math.max(margin, window.innerHeight - menu.offsetHeight - margin));
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
    };
    place();
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menu.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
      previous?.focus({ preventScroll: true });
    };
  }, [request]);

  useEffect(() => {
    if (request.cardId && !cards[request.cardId]) onClose();
  }, [cards, onClose, request.cardId]);

  useEffect(() => {
    const menu = ref.current;
    function dismiss(event: Event) {
      if (menu && event.target instanceof Node && menu.contains(event.target)) return;
      onClose();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
      const items = menu ? [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')] : [];
      if (!items.length) return;
      event.preventDefault();
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : event.key === 'ArrowDown' ? (current + 1) % items.length : (current - 1 + items.length) % items.length;
      items[next]?.focus();
    }
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', dismiss, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', dismiss, true);
    };
  }, [onClose]);

  if (request.cardId && !card) return null;

  function choose(action: () => void) {
    action();
    onClose();
  }

  function targetIds() {
    if (!card) return [];
    return selectedIds.includes(card.id) ? selectedIds : [card.id];
  }

  function create(type: CardType) {
    const state = useWorkspaceStore.getState();
    const pos = snapToGrid(request.world);
    const id = state.createCard(type, { boardId: state.activeBoardId, x: pos.x, y: pos.y,
      ...(type === 'column' ? { initialData: { title: '分栏' } } : {}) });
    state.selectCards([id]);
  }

  const duplicable = contentIds(targetIds(), cards);
  const items = card ? <>
    <Item label="创建副本" shortcut="⌘D / Ctrl+D" disabled={!duplicable.length}
      onSelect={() => choose(() => useWorkspaceStore.getState().duplicateCards(targetIds()))} />
    <Item label="复制卡片" shortcut="⌘C / Ctrl+C" disabled={!targetIds().some(id => canCopyCard(cards[id]))} onSelect={() => choose(() => {
      const state = useWorkspaceStore.getState();
      copyCardsToClipboard(targetIds().map(id => state.cards[id]).filter((item): item is Card => Boolean(item)));
    })} />
    <Item label="连接箭头" onSelect={() => choose(() => useWorkspaceStore.getState().startConnecting(card.id))} />
    <Item label="置顶" onSelect={() => choose(() => useWorkspaceStore.getState().bringToFront(card.id))} />
    <Item label="置底" onSelect={() => choose(() => useWorkspaceStore.getState().sendToBack(card.id))} />
    <Item label="移至未整理" onSelect={() => choose(() => {
      useWorkspaceStore.getState().updateCard(card.id, { boardId: 'unsorted', columnId: null });
    })} />
    <div role="separator" className="my-1 h-px bg-(--border-chrome)" />
    <Item label="删除" shortcut="⌫" danger onSelect={() => choose(() => useWorkspaceStore.getState().moveCardsToTrash(targetIds()))} />
  </> : <>
    {creators.map(([type, label]) => <Item key={type} label={label} onSelect={() => choose(() => create(type))} />)}
    <div role="separator" className="my-1 h-px bg-(--border-chrome)" />
    <Item label="粘贴卡片" disabled={!canPaste} onSelect={() => choose(() => {
      pasteCardsToBoard(useWorkspaceStore.getState().activeBoardId, request.world);
    })} />
    <Item label="适配画布" shortcut="Shift+1" onSelect={() => choose(onFitToContent)} />
  </>;

  return createPortal(<div ref={ref} role="menu" aria-label={card ? '卡片菜单' : '画布菜单'} data-context-menu
    className="fixed z-50 max-h-[calc(100dvh-1rem)] min-w-52 overflow-y-auto rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-chrome) p-1 text-(--text-primary) shadow-(--shadow-popover) motion-safe:transition-[opacity,transform] motion-safe:duration-150 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]"
    style={{ left: request.x, top: request.y }}
    onContextMenu={event => event.preventDefault()}
    onPointerDown={event => event.stopPropagation()}
    onWheel={event => event.stopPropagation()}>
    {items}
  </div>, document.body);
}
