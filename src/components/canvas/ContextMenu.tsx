import {
  AlertTriangle, ArrowDownToLine, ArrowRightLeft, ArrowUpToLine, CheckSquare, ChevronLeft, ChevronRight,
  ClipboardPaste, ClipboardType, Columns3, Copy, CopyPlus, CornerRightUp,
  FileText, Film, Folder, Heading, Inbox, Layers, Link2, Maximize, Palette, PenTool, StickyNote, Table2,
  Trash2, type LucideIcon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { hasCopiedCards, subscribeCardClipboard } from '../../lib/cardClipboard';
import {
  bringToFrontCommand, copySelectionCommand, createCardCommand, deleteSelectionCommand, duplicateCardsCommand,
  moveToUnsortedCommand, pasteInternalCardsCommand, pastePlainTextCommand, sendToBackCommand, startConnectingCommand,
} from '../../lib/cardCommands';
import { canCopyCard } from '../../lib/cardCopies';
import {
  commitCardConversion,
  getConversionPlans,
  planCardConversion,
  type ConvertibleTargetType,
} from '../../lib/convertCard';
import type { Point } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { CardId, CardType } from '../../types/workspace';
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

const targetIcons: Record<ConvertibleTargetType, LucideIcon> = {
  note: StickyNote,
  document: FileText,
  todo: CheckSquare,
  heading: Heading,
  table: Table2,
  link: Link2,
  media: Film,
};

function Divider() {
  return <div role="separator" className="mx-2 my-1 h-px bg-(--border-chrome)" />;
}

function Item({ icon: Icon, label, shortcut, hint, trailingIcon: TrailingIcon, layout = 'row', danger, disabled, title, dataAction, onSelect }: {
  icon: LucideIcon; label: string; shortcut?: string; hint?: string; trailingIcon?: LucideIcon;
  layout?: 'row' | 'tile' | 'pair'; danger?: boolean; disabled?: boolean; title?: string; dataAction?: string;
  onSelect: () => void;
}) {
  const tile = layout === 'tile';
  return <button type="button" role="menuitem" tabIndex={-1} disabled={disabled} title={title} data-menu-action={dataAction} onClick={onSelect}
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
    <span className="truncate">{label}</span>
    {hint && <span className="ml-auto shrink-0 text-meta text-(--text-muted)">{hint}</span>}
    {shortcut && <kbd className="ml-auto shrink-0 font-sans text-meta tracking-wide text-(--text-muted)">{shortcut}</kbd>}
    {TrailingIcon && <TrailingIcon aria-hidden="true" size={14} className="ml-auto shrink-0 text-(--text-muted)" />}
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

export function ContextMenu({ request, onClose, onFitToContent, onConnect, coveredCount = 0, onShowCovered }: {
  request: ContextMenuRequest;
  onClose: () => void;
  onFitToContent?: () => void;
  onConnect?: (type: CardType) => void;
  coveredCount?: number;
  onShowCovered?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cards = useWorkspaceStore(state => state.cards);
  const selectedIds = useWorkspaceStore(state => state.selectedCardIds);
  const canPaste = useSyncExternalStore(subscribeCardClipboard, hasCopiedCards, () => false);
  const card = request.cardId ? cards[request.cardId] : undefined;
  const [view, setView] = useState<'main' | 'convert' | 'preview'>('main');
  const [pendingTarget, setPendingTarget] = useState<ConvertibleTargetType | null>(null);

  useEffect(() => {
    setView('main');
    setPendingTarget(null);
  }, [request]);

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
    const firstFocusable = view === 'preview'
      ? menu.querySelector<HTMLButtonElement>('button:not(:disabled)')
      : menu.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    firstFocusable?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
    };
  }, [request, view, pendingTarget]);

  useLayoutEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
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
        if (view === 'preview') return;
        onClose();
        return;
      }
      if (view === 'preview') return;
      if (view === 'main' && event.key === 'ArrowRight'
        && document.activeElement instanceof HTMLElement
        && document.activeElement.dataset.menuAction === 'open-convert') {
        event.preventDefault();
        event.stopPropagation();
        setView('convert');
        return;
      }
      if (view === 'convert' && event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        setView('main');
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
  }, [onClose, view]);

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
    if (onConnect) onConnect(type);
    else createCardCommand(type, request.world);
  }

  const ids = targetIds();
  const copyable = ids.some(id => canCopyCard(cards[id]));
  const conversionPlans = card && ids.length === 1 ? getConversionPlans(card) : [];
  const previewPlan = card && view === 'preview' && pendingTarget ? planCardConversion(card, pendingTarget) : null;

  function handleSelectConversion(targetType: ConvertibleTargetType) {
    if (!card) return;
    const plan = planCardConversion(card, targetType);
    if (plan.status === 'blocked') return;
    if (plan.losses.length > 0) {
      setPendingTarget(targetType);
      setView('preview');
      return;
    }
    commitCardConversion(card.id, targetType);
    onClose();
  }

  const items = card && view === 'preview' && previewPlan ? <div data-convert-preview className="grid gap-2.5 p-2">
    <div className="flex items-center gap-2 text-ui font-medium text-(--text-primary)">
      <AlertTriangle aria-hidden="true" size={16} className="shrink-0 text-(--accent-primary)" />
      <span>转换为{previewPlan.label}</span>
    </div>
    {previewPlan.status === 'ready' ? <>
      <ul className="grid gap-1.5 pl-4 text-meta leading-relaxed text-(--text-secondary) list-disc">
        {previewPlan.losses.map(loss => <li key={loss.code}>{loss.message}</li>)}
      </ul>
      <div className="rounded-(--radius-control) bg-(--bg-column-slot) px-2.5 py-2 text-meta text-(--text-secondary) whitespace-pre-wrap break-words line-clamp-4">
        {previewPlan.previewText}
      </div>
    </> : <p className="text-meta text-(--accent-danger)">{previewPlan.reason}</p>}
    <div className="flex items-center justify-end gap-2 pt-0.5">
      <button type="button" onClick={onClose}
        className="h-8 cursor-pointer rounded-(--radius-control) px-3 text-ui text-(--text-secondary) hover:bg-(--bg-hover) focus-visible:outline-2 focus-visible:outline-(--accent-primary)">
        取消
      </button>
      <button type="button" disabled={previewPlan.status !== 'ready'}
        onClick={() => {
          if (previewPlan.status !== 'ready') return;
          commitCardConversion(card.id, previewPlan.targetType);
          onClose();
        }}
        className="editor-tool editor-save h-8 px-3 text-ui disabled:cursor-default disabled:opacity-45">
        确认转换
      </button>
    </div>
  </div> : card && view === 'convert' ? <>
    <Item icon={ChevronLeft} label="返回" onSelect={() => setView('main')} />
    <Divider />
    {conversionPlans.map(plan => <Item
      key={plan.targetType}
      icon={targetIcons[plan.targetType]}
      label={plan.label}
      hint={plan.status === 'blocked' ? plan.shortReason : plan.losses.length > 0 ? '需确认' : undefined}
      title={plan.status === 'blocked' ? plan.reason : undefined}
      disabled={plan.status === 'blocked'}
      onSelect={() => handleSelectConversion(plan.targetType)}
    />)}
  </> : card ? <>
    <Item icon={CopyPlus} label="创建副本" shortcut={shortcutModifier + 'D'} disabled={!copyable}
      onSelect={() => choose(() => { duplicateCardsCommand(ids); })} />
    <Item icon={Copy} label="复制卡片" shortcut={shortcutModifier + 'C'} disabled={!copyable}
      onSelect={() => choose(() => { copySelectionCommand(ids); })} />
    {conversionPlans.length > 0 && <>
      <Divider />
      <Item icon={ArrowRightLeft} label="转换为" trailingIcon={ChevronRight} dataAction="open-convert"
        onSelect={() => setView('convert')} />
    </>}
    <Divider />
    <Item icon={CornerRightUp} label="连接箭头" onSelect={() => choose(() => startConnectingCommand(card.id))} />
    {onShowCovered && coveredCount > 0 && <Item icon={Layers} label={'下方 ' + coveredCount + ' 张'} onSelect={() => choose(onShowCovered)} />}
    <Item icon={ArrowUpToLine} label="置顶" onSelect={() => choose(() => bringToFrontCommand(card.id))} />
    <Item icon={ArrowDownToLine} label="置底" onSelect={() => choose(() => sendToBackCommand(card.id))} />
    <Item icon={Inbox} label="移至未整理" onSelect={() => choose(() => { moveToUnsortedCommand([card.id]); })} />
    <Divider />
    <Item icon={Trash2} label="删除" shortcut={appleShortcuts ? '⌫' : 'Del'} danger
      onSelect={() => choose(() => deleteSelectionCommand(ids))} />
  </> : <>
    {onConnect && <div className="flex items-center gap-2 px-3 py-2 text-ui font-medium text-(--text-secondary)">
      <CornerRightUp size={15} aria-hidden="true" />新建并连接
    </div>}
    <div role="group" aria-label="新建卡片" className="grid grid-cols-3 gap-0.5">
      {creators.map(([type, label, icon]) => <Item key={type} icon={icon} layout="tile" label={label}
        onSelect={() => choose(() => create(type))} />)}
    </div>
    <Divider />
    <div role="group" aria-label="组织看板" className="grid grid-cols-2 gap-0.5">
      <Item icon={Columns3} layout="pair" label="分栏" onSelect={() => choose(() => create('column'))} />
      <Item icon={Folder} layout="pair" label="子看板" onSelect={() => choose(() => create('board'))} />
    </div>
    {!onConnect && onFitToContent && <>
    <Divider />
    <Item icon={ClipboardPaste} label="粘贴卡片" shortcut={shortcutModifier + 'V'} disabled={!canPaste} onSelect={() => choose(() => {
      pasteInternalCardsCommand({ anchorWorldPoint: request.world });
    })} />
    <Item icon={ClipboardType} label="粘贴为纯文本" shortcut={appleShortcuts ? '⌘⇧V' : 'Ctrl+Shift+V'} onSelect={() => choose(() => {
      void pastePlainTextCommand({
        boardId: useWorkspaceStore.getState().activeBoardId,
        anchorWorldPoint: request.world,
        ignoreMenu: true,
      });
    })} />
    <Item icon={Maximize} label="适配画布" shortcut={appleShortcuts ? '⇧1' : 'Shift+1'} onSelect={() => choose(onFitToContent)} />
    </>}
  </>;

  return createPortal(<div ref={ref} role={view === 'preview' ? 'dialog' : 'menu'}
    aria-label={view === 'preview' ? '转换损失预览' : view === 'convert' ? '转换为' : card ? '卡片菜单' : onConnect ? '新建并连接' : '画布菜单'}
    data-context-menu
    className={'tool-popover group/menu fixed z-50 transition-none max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain p-1.5 select-none ' +
      (view === 'preview' ? 'w-72' : card ? 'w-55' : 'w-62')}
    style={{ left: request.x, top: request.y }}
    onContextMenu={event => event.preventDefault()}
    onPointerMove={event => { delete event.currentTarget.dataset.keyboard; }}
    onPointerDown={event => event.stopPropagation()}
    onWheel={event => event.stopPropagation()}>
    {items}
  </div>, document.body);
}
