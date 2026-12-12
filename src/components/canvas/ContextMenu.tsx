import {
  ArrowDownToLine, ArrowUpToLine, CheckSquare, ClipboardPaste, Columns3, Copy, CopyPlus, CornerRightUp,
  FileText, Film, Folder, Heading, Inbox, Layers, Link2, Maximize, Palette, PenTool, StickyNote, Table2,
  Trash2, type LucideIcon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  copyCardsToClipboard, hasCopiedCards, pasteCardsToBoard, subscribeCardClipboard,
} from '../../lib/cardClipboard';
import { canCopyCard } from '../../lib/cardCopies';
import { snapToGrid, type Point } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card, CardId, CardType } from '../../types/workspace';
import { appleShortcuts, shortcutModifier } from '../chrome/uiCopy';

export interface ContextMenuRequest {
  x: number;
  y: number;
  world: Point;
  cardId: CardId | null;
}

const creators = [
  ['note', '笔记', StickyNote], ['todo', '待办', CheckSquare], ['table', '表格', Table2],
  ['link', '链接', Link2], ['document', '文档', FileText], ['media', '音视频', Film],
  ['heading', '大标题', Heading], ['color', '色卡', Palette], ['sketch', '手绘', PenTool],
] as const satisfies ReadonlyArray<readonly [CardType, string, LucideIcon]>;

function Divider() {
  return <div role="separator" className="mx-2 my-1 h-px bg-(--border-chrome)" />;
}

function Item({ icon: Icon, label, shortcut, layout = 'row', danger, disabled, onSelect }: {
  icon: LucideIcon; label: string; shortcut?: string; layout?: 'row' | 'tile' | 'pair';
  danger?: boolean; disabled?: boolean; onSelect: () => void;
}) {
  const tile = layout === 'tile';
  return <button type="button" role="menuitem" tabIndex={-1} disabled={disabled} onClick={onSelect}
    aria-label={layout === 'row' ? label : '新建' + label}
    className={'group/item flex w-full cursor-pointer items-center rounded-(--radius-control) outline-none disabled:cursor-default disabled:opacity-45 ' +
      'motion-safe:transition-[background-color,color] motion-safe:duration-150 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)] ' +
      'group-data-[keyboard]/menu:focus:outline-solid outline-2 -outline-offset-2 outline-(--accent-primary) ' +
      (danger ? 'text-(--accent-danger) enabled:hover:bg-(--accent-danger)/10 active:bg-(--accent-danger)/15 ' :
        'text-(--text-primary) enabled:hover:bg-(--bg-hover) enabled:active:bg-(--accent-primary-soft) ') +
      (tile ? 'h-15 flex-col justify-center gap-1 text-meta' :
        'h-10 gap-2.5 px-3 text-ui ' + (layout === 'pair' ? 'justify-center' : 'text-left'))}>
    <Icon aria-hidden="true" size={tile ? 19 : 16} strokeWidth={1.7}
      className={danger ? 'shrink-0' : 'shrink-0 text-(--text-secondary) group-enabled/item:group-hover/item:text-(--accent-primary)'} />
    <span>{label}</span>
    {shortcut && <kbd className="ml-auto shrink-0 font-sans text-meta tracking-wide text-(--text-muted)">{shortcut}</kbd>}
  </button>;
}

// Match the rendered rows, including the transition from three tools to two containers.
function moveFocus(menu: HTMLElement, key: string) {
  const items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];
  if (!items.length) return;
  const current = items.find(item => item === document.activeElement);
  if (key === 'Home' || key === 'End' || !current) {
    const last = key === 'End' || key === 'ArrowUp' || key === 'ArrowLeft';
    items[last ? items.length - 1 : 0].focus();
    return;
  }
  const step = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const row = items.filter(item => item.offsetTop === current.offsetTop);
    row[(row.indexOf(current) + step + row.length) % row.length].focus();
    return;
  }
  const rows = [...new Set(items.map(item => item.offsetTop))];
  const next = rows[(rows.indexOf(current.offsetTop) + step + rows.length) % rows.length];
  const center = (item: HTMLElement) => item.offsetLeft + item.offsetWidth / 2;
  const distance = (item: HTMLElement) => Math.abs(center(item) - center(current));
  items.filter(item => item.offsetTop === next).sort((a, b) => distance(a) - distance(b))[0].focus();
}

export function ContextMenu({ request, onClose, onFitToContent, coveredCount, onShowCovered }: {
  request: ContextMenuRequest;
  onClose: () => void;
  onFitToContent: () => void;
  coveredCount: number;
  onShowCovered: () => void;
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
      const position = (anchor: number, size: number, viewport: number) => {
        const end = viewport - size - margin;
        const start = anchor + 4 > end && anchor - size - 4 >= margin ? anchor - size - 4 : anchor + 4;
        return Math.max(margin, Math.min(start, end)) + 'px';
      };
      menu.style.left = position(request.x, menu.offsetWidth, window.innerWidth);
      menu.style.top = position(request.y, menu.offsetHeight, window.innerHeight);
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
      if (event.key === 'Tab') {
        onClose();
        return;
      }
      if (!menu || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      menu.dataset.keyboard = '';
      moveFocus(menu, event.key);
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

  const copyable = targetIds().some(id => canCopyCard(cards[id]));
  const items = card ? <>
    <Item icon={CopyPlus} label="创建副本" shortcut={shortcutModifier + 'D'} disabled={!copyable}
      onSelect={() => choose(() => useWorkspaceStore.getState().duplicateCards(targetIds()))} />
    <Item icon={Copy} label="复制卡片" shortcut={shortcutModifier + 'C'} disabled={!copyable} onSelect={() => choose(() => {
      const state = useWorkspaceStore.getState();
      copyCardsToClipboard(targetIds().map(id => state.cards[id]).filter((item): item is Card => Boolean(item)));
    })} />
    <Divider />
    <Item icon={CornerRightUp} label="连接箭头" onSelect={() => choose(() => useWorkspaceStore.getState().startConnecting(card.id))} />
    {coveredCount > 0 && <Item icon={Layers} label={'下方 ' + coveredCount + ' 张'} onSelect={() => choose(onShowCovered)} />}
    <Item icon={ArrowUpToLine} label="置顶" onSelect={() => choose(() => useWorkspaceStore.getState().bringToFront(card.id))} />
    <Item icon={ArrowDownToLine} label="置底" onSelect={() => choose(() => useWorkspaceStore.getState().sendToBack(card.id))} />
    <Item icon={Inbox} label="移至未整理" onSelect={() => choose(() => {
      useWorkspaceStore.getState().updateCard(card.id, { boardId: 'unsorted', columnId: null });
    })} />
    <Divider />
    <Item icon={Trash2} label="删除" shortcut={appleShortcuts ? '⌫' : 'Del'} danger
      onSelect={() => choose(() => useWorkspaceStore.getState().moveCardsToTrash(targetIds()))} />
  </> : <>
    <div role="group" aria-label="新建卡片" className="grid grid-cols-3 gap-0.5">
      {creators.map(([type, label, icon]) => <Item key={type} icon={icon} layout="tile" label={label}
        onSelect={() => choose(() => create(type))} />)}
    </div>
    <Divider />
    <div role="group" aria-label="组织看板" className="grid grid-cols-2 gap-0.5">
      <Item icon={Columns3} layout="pair" label="分栏" onSelect={() => choose(() => create('column'))} />
      <Item icon={Folder} layout="pair" label="子看板" onSelect={() => choose(() => create('board'))} />
    </div>
    <Divider />
    <Item icon={ClipboardPaste} label="粘贴卡片" shortcut={shortcutModifier + 'V'} disabled={!canPaste} onSelect={() => choose(() => {
      pasteCardsToBoard(useWorkspaceStore.getState().activeBoardId, request.world);
    })} />
    <Item icon={Maximize} label="适配画布" shortcut={appleShortcuts ? '⇧1' : 'Shift+1'} onSelect={() => choose(onFitToContent)} />
  </>;

  return createPortal(<div ref={ref} role="menu" aria-label={card ? '卡片菜单' : '画布菜单'} data-context-menu
    className={'group/menu fixed z-50 transition-none max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-[calc(var(--radius-control)+6px)] border border-(--border-chrome) bg-(--bg-chrome) p-1.5 shadow-(--shadow-popover) select-none ' +
      (card ? 'w-55' : 'w-62')}
    style={{ left: request.x, top: request.y }}
    onContextMenu={event => event.preventDefault()}
    onPointerMove={event => { delete event.currentTarget.dataset.keyboard; }}
    onPointerDown={event => event.stopPropagation()}
    onWheel={event => event.stopPropagation()}>
    {items}
  </div>, document.body);
}
