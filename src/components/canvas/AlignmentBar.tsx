import {
  AlignHorizontalJustifyStart, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd,
  AlignHorizontalSpaceBetween, AlignVerticalSpaceBetween,
  Columns3, LayoutGrid, Paintbrush, PaintBucket, Palette, Pipette, RotateCcw, Rows3,
} from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { contrastInk, pairedPaper } from '../../lib/colorUtils';
import {
  alignCards, arrangeCards, distributeCards,
  type Alignment, type ArrangeMode, type Axis, type CardRect,
} from '../../lib/layout';
import { accents as stripPresets, accentNames as stripLabel } from '../../lib/palette';
import { shades, type Hex } from '../../lib/shades';
import {
  applyBatchStyleToSelection, commonStyleCapabilities, copyStyleFromSelection,
  hasCopiedCardStyle, pasteStyleToSelection, subscribeCardStyleClipboard,
} from '../../lib/styleClipboard';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card, CardTint, CardTransactionOp, HeadingCard } from '../../types/workspace';
import {
  accentValue, cardSurface, clearedStrip, isHexColor, paperInk, pickerHex, readTokenHex, tintLabel, tintOrder,
} from '../cards/cardColors';
import { positionCardPopover } from '../cards/positionCardPopover';
import { ShadeButton } from '../cards/ShadeButton';

const alignTools = [
  ['left', '左对齐', AlignHorizontalJustifyStart],
  ['centerX', '水平居中', AlignHorizontalJustifyCenter],
  ['right', '右对齐', AlignHorizontalJustifyEnd],
  ['top', '顶对齐', AlignVerticalJustifyStart],
  ['middleY', '垂直居中', AlignVerticalJustifyCenter],
  ['bottom', '底对齐', AlignVerticalJustifyEnd],
  ['horizontal', '水平等距', AlignHorizontalSpaceBetween],
  ['vertical', '垂直等距', AlignVerticalSpaceBetween],
] as const;

const arrangeTools = [
  ['row', '横排整理', Columns3],
  ['column', '竖排整理', Rows3],
  ['grid', '网格整理', LayoutGrid],
] as const;

const headingLevels: readonly { level: 1 | 2 | 3; label: string; title: string }[] = [
  { level: 1, label: 'H1', title: '一级标题' },
  { level: 2, label: 'H2', title: '二级标题' },
  { level: 3, label: 'H3', title: '三级标题' },
];

const headingAligns: readonly { align: 'left' | 'center' | 'right'; label: string; title: string }[] = [
  { align: 'left', label: '左', title: '左对齐' },
  { align: 'center', label: '中', title: '居中对齐' },
  { align: 'right', label: '右', title: '右对齐' },
];

const barButton = 'grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-(--text-secondary) enabled:hover:bg-(--bg-hover) focus-visible:outline-2 focus-visible:outline-(--accent-primary) disabled:cursor-default disabled:opacity-40';
const tile = 'relative h-7 min-w-0 cursor-pointer overflow-hidden rounded-md border border-(--border-card-hover) hover:outline hover:outline-offset-1 hover:outline-(--text-muted) aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-(--accent-primary) focus-visible:outline-2 focus-visible:outline-(--accent-primary)';
const actionButton = 'flex h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 text-meta text-(--text-secondary) hover:bg-(--bg-hover) disabled:cursor-default disabled:opacity-40 aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary)';

function BatchSwatch({ label, color, stripe, pressed, onClick, tones, onShade, selected, paper }: {
  tones: readonly Hex[];
  onShade: (value: Hex) => void;
  selected?: string;
  paper?: (hex: Hex) => string;
  label: string;
  color: string;
  stripe?: string;
  pressed: boolean;
  onClick: () => void;
}) {
  return <ShadeButton tones={tones} selected={selected} onShade={onShade} paper={paper} type="button"
    aria-label={label} aria-pressed={pressed} className={tile + ' w-full'}
    style={{ backgroundColor: color }} onClick={onClick}>
    {stripe && <span className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: stripe }} />}
  </ShadeButton>;
}

function sharedValue<T>(items: readonly T[]): T | undefined {
  if (!items.length) return undefined;
  const first = items[0];
  return items.every(item => item === first) ? first : undefined;
}

export function AlignmentBar({ freeCards, measure }: {
  freeCards: Card[];
  measure: (cards: Card[]) => CardRect[];
}) {
  const ids = useWorkspaceStore(s => s.selectedCardIds);
  const activeBoardId = useWorkspaceStore(s => s.activeBoardId);
  const cards = useWorkspaceStore(s => s.cards);
  const hasCopiedStyle = useSyncExternalStore(subscribeCardStyleClipboard, hasCopiedCardStyle, () => false);
  const [styleOpen, setStyleOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const selectedCards = ids
    .map(id => cards[id])
    .filter((card): card is Card => Boolean(card) && card.boardId === activeBoardId);
  const selectedCount = selectedCards.length;
  const freeIds = new Set(freeCards.map(card => card.id));
  const freeSelected = selectedCards.filter(card => card.columnId === null && freeIds.has(card.id));
  const movableFree = freeSelected.filter(card => !card.lockedPosition);

  useEffect(() => {
    if (selectedCount < 2 && styleOpen) setStyleOpen(false);
  }, [selectedCount, styleOpen]);

  useEffect(() => {
    if (!styleOpen) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target) && !panel.current?.contains(event.target)) {
        setStyleOpen(false);
      }
    }
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [styleOpen]);

  useLayoutEffect(() => {
    const panelEl = panel.current;
    const triggerEl = trigger.current;
    if (!styleOpen || !panelEl || !triggerEl) return;
    const stop = positionCardPopover(triggerEl, panelEl, 'end');
    panelEl.scrollTop = 0;
    panelEl.focus({ preventScroll: true });
    return stop;
  }, [styleOpen]);

  if (selectedCount < 2) return null;

  const selectedIds = selectedCards.map(card => card.id);
  const caps = commonStyleCapabilities(selectedCards);
  const canLayout = freeSelected.length >= 2 && movableFree.length >= 1;
  const canDistribute = freeSelected.length >= 3 && movableFree.length >= 1;

  function applyLayout(mode: Alignment | Axis | ArrangeMode) {
    if (!canLayout) return;
    if ((mode === 'horizontal' || mode === 'vertical') && !canDistribute) return;
    const rects = measure(freeSelected);
    if (rects.length !== freeSelected.length) return;
    const updates = mode === 'horizontal' || mode === 'vertical'
      ? distributeCards(rects, mode)
      : mode === 'row' || mode === 'column' || mode === 'grid'
        ? arrangeCards(rects, mode)
        : alignCards(rects, mode);
    const state = useWorkspaceStore.getState();
    const ops: CardTransactionOp[] = [];
    for (const { id, x, y } of updates) {
      const current = state.cards[id];
      if (!current || current.lockedPosition || current.columnId !== null) continue;
      if (Math.abs(current.x - x) < 1e-6 && Math.abs(current.y - y) < 1e-6) continue;
      ops.push({ op: 'update', cardId: id, patch: { x, y } });
    }
    if (!ops.length) return;
    const result = state.commitCardTransaction(ops);
    if (result.ok) state.bumpLayoutVersion();
  }

  function commitBatchSurface(
    options: { tint?: CardTint; topStripColor?: string; transparent?: boolean },
    historyKey?: string,
  ) {
    const state = useWorkspaceStore.getState();
    const ops: CardTransactionOp[] = [];
    for (const card of selectedCards) {
      const patch: Partial<Card> = {};
      if (options.tint !== undefined && (card.tint ?? 'default') !== options.tint) {
        patch.tint = options.tint;
      }
      if (options.tint !== undefined && (card.type === 'note' || card.type === 'sketch') && card.transparent) {
        patch.transparent = false;
      }
      if (options.topStripColor !== undefined && (card.topStripColor ?? clearedStrip) !== options.topStripColor) {
        patch.topStripColor = options.topStripColor;
      }
      if (options.transparent !== undefined && (card.type === 'note' || card.type === 'sketch') && Boolean(card.transparent) !== options.transparent) {
        patch.transparent = options.transparent;
      }
      if (Object.keys(patch).length) ops.push({ op: 'update', cardId: card.id, patch });
    }
    if (!ops.length) return;
    state.commitCardTransaction(ops, historyKey ? { historyKey } : undefined);
  }

  function renderColorRow(kind: 'paper' | 'strip' | 'pair') {
    const paper = kind !== 'strip';
    const stripe = kind !== 'paper';
    const title = kind === 'paper' ? '背景底色' : kind === 'strip' ? '顶部色条' : '底色与色条';
    const label = kind === 'paper' ? '底色' : kind === 'strip' ? '色条' : '组合';
    const group = kind === 'pair' ? '配套颜色' : title;
    const reset = kind === 'paper' ? '背景底色：默认' : kind === 'strip' ? '无顶部色条' : '重置';
    const base = readTokenHex('--bg-card') ?? '#ffffff';
    const strengths = contrastInk(base) === 'light'
      ? [0.5, 0.43, 0.37, 0.3, 0.24, 0.18, 0.12, 0.07]
      : [0.12, 0.18, 0.24, 0.3, 0.37, 0.43, 0.5, 0.57];

    const sharedTint = sharedValue(selectedCards.map(c => c.tint ?? 'default'));
    const sharedStrip = sharedValue(selectedCards.map(c => c.topStripColor ?? clearedStrip));
    const allTransparent = caps.transparent && selectedCards.every(c => (c.type === 'note' || c.type === 'sketch') && c.transparent === true);
    const anyStyledPaper = selectedCards.some(c => (c.tint && c.tint !== 'default') || ((c.type === 'note' || c.type === 'sketch') && c.transparent));
    const anyStyledStrip = selectedCards.some(c => Boolean(accentValue(c.topStripColor)));

    const customStrip = sharedStrip && isHexColor(sharedStrip) ? sharedStrip : undefined;
    const customTint = !allTransparent && sharedTint && isHexColor(sharedTint) ? sharedTint : undefined;
    const active = kind === 'paper' ? customTint : kind === 'strip' ? customStrip
      : customStrip && customTint === pairedPaper(customStrip, base) ? customStrip : undefined;
    const initial = stripe ? pickerHex(sharedStrip)
      : customTint ?? (sharedTint && sharedTint !== 'default' ? readTokenHex('--tint-' + sharedTint) : null) ?? base;

    function applyRow(tint: CardTint, topStripColor: string, historyKey?: string) {
      commitBatchSurface({
        ...(paper ? { tint } : {}),
        ...(stripe ? { topStripColor } : {}),
      }, historyKey);
    }

    return <div role="group" aria-label={group} className="grid gap-1.5">
      <div className="flex items-center justify-between">
        <p className="text-ui font-medium" title={title}>{label}</p>
        <div className="flex items-center gap-1">
          {kind === 'paper' && caps.transparent && <button type="button" className={actionButton}
            aria-label="背景底色：透明无框底" aria-pressed={allTransparent}
            onClick={() => commitBatchSurface({ transparent: !allTransparent })}>透明</button>}
          <button type="button" aria-label={reset} title={reset} className={actionButton}
            disabled={!(paper && anyStyledPaper) && !(stripe && anyStyledStrip)}
            onClick={() => applyRow('default', clearedStrip)}><RotateCcw size={13} /></button>
        </div>
      </div>
      <div className="grid grid-cols-9 gap-1.5">
        {stripPresets.map((key, i) => {
          const tint = tintOrder[i];
          const tones = kind === 'paper' ? shades[key].map((hex, index) =>
            pairedPaper(hex, base, strengths[index])) : shades[key];
          return <BatchSwatch key={key} tones={tones} selected={active}
            paper={kind === 'pair' ? hex => pairedPaper(hex, base) : undefined}
            onShade={hex => applyRow(kind === 'pair' ? pairedPaper(hex, base) : hex, hex)}
            label={group + '：' + (stripe ? stripLabel[key] : tintLabel[tint])}
            color={paper ? cardSurface(tint) : 'var(--bg-card)'}
            stripe={stripe ? accentValue(key) : undefined}
            pressed={(!paper || (!allTransparent && sharedTint === tint)) && (!stripe || sharedStrip === key)}
            onClick={() => applyRow(tint, key)} />;
        })}
        <label title={'自定义' + title} className={tile + ' grid place-items-center text-(--text-secondary) focus-within:outline-2 focus-within:outline-(--accent-primary)' +
          (active ? ' outline-2 outline-offset-1 outline-(--accent-primary)' : '')}>
          {active && paper && <span className="absolute inset-0" style={{ backgroundColor: customTint }} />}
          {active && stripe && <span className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: active }} />}
          <Pipette size={14} className={'relative ' + (active && stripe ? 'mt-1.5' : '')}
            style={{ color: active && paper ? paperInk(customTint) : undefined }} />
          <input type="color" className="absolute inset-0 size-full cursor-pointer opacity-0" aria-label={'自定义' + title}
            value={initial} onChange={event => {
              const hex = event.currentTarget.value;
              if (isHexColor(hex)) applyRow(kind === 'pair' ? pairedPaper(hex, base) : hex, hex, 'batch-style-' + kind);
            }} />
        </label>
      </div>
    </div>;
  }

  const sharedHeadingLevel = caps.heading
    ? sharedValue((selectedCards as HeadingCard[]).map(card => card.level))
    : undefined;
  const sharedHeadingAlign = caps.heading
    ? sharedValue((selectedCards as HeadingCard[]).map(card => card.align))
    : undefined;

  return <div ref={root} role="toolbar" aria-label="多选工具栏" data-multi-select-toolbar="true"
    onPointerDown={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}
    className="editor-tools absolute bottom-12 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 flex-nowrap items-center gap-0.5 overflow-x-auto">
    <span className="shrink-0 px-1.5 text-meta tabular-nums text-(--text-secondary)" aria-live="polite">
      {selectedCount} 项
    </span>
    <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-(--border-chrome)" />
    {alignTools.map(([mode, label, Icon]) => {
      const isDistribute = mode === 'horizontal' || mode === 'vertical';
      const disabled = isDistribute ? !canDistribute : !canLayout;
      return <button key={mode} type="button" data-tooltip={disabled && !movableFree.length && freeSelected.length >= 2 ? label + '（位置已锁定）' : label}
        aria-label={label} disabled={disabled} className={barButton}
        onClick={() => applyLayout(mode)}><Icon size={15} aria-hidden="true" /></button>;
    })}
    <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-(--border-chrome)" />
    {arrangeTools.map(([mode, label, Icon]) => <button key={mode} type="button"
      data-tooltip={!canLayout && !movableFree.length && freeSelected.length >= 2 ? label + '（位置已锁定）' : label}
      aria-label={label} disabled={!canLayout} className={barButton}
      onClick={() => applyLayout(mode)}><Icon size={15} aria-hidden="true" /></button>)}
    <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-(--border-chrome)" />
    <button ref={trigger} type="button" data-tooltip="批量样式" aria-label="批量样式"
      aria-haspopup="dialog" aria-expanded={styleOpen} aria-controls={styleOpen ? panelId : undefined}
      className={barButton + ' aria-expanded:bg-(--accent-primary-soft) aria-expanded:text-(--accent-primary)'}
      onClick={() => setStyleOpen(open => !open)}>
      <Palette size={15} aria-hidden="true" />
    </button>
    <button type="button" data-tooltip="复制样式 (⌘⇧C / Ctrl+Shift+C)" aria-label="复制样式" className={barButton}
      onClick={() => { copyStyleFromSelection(selectedIds); }}>
      <Paintbrush size={15} aria-hidden="true" />
    </button>
    <button type="button" data-tooltip="粘贴样式 (⌘⇧V / Ctrl+Shift+V)" aria-label="粘贴样式"
      disabled={!hasCopiedStyle} className={barButton}
      onClick={() => { pasteStyleToSelection(selectedIds); }}>
      <PaintBucket size={15} aria-hidden="true" />
    </button>

    {styleOpen && createPortal(<div ref={panel} id={panelId} role="dialog" aria-label="批量样式" tabIndex={-1} data-canvas-overlay
      onPointerDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key !== 'Escape') return;
        event.stopPropagation();
        setStyleOpen(false);
        trigger.current?.focus();
      }}
      className="tool-popover fixed z-50 max-h-[min(80dvh,calc(100dvh-1rem))] w-[19rem] max-w-[calc(100vw-1rem)] overflow-auto overscroll-contain p-4 outline-none">
      <div className="grid gap-3">
        {caps.heading && <div className="grid gap-2">
          <div role="group" aria-label="批量标题字号" className="flex items-center justify-between gap-2">
            <span className="text-ui font-medium">标题字号</span>
            <div className="flex items-center gap-1">
              {headingLevels.map(item => <button key={item.level} type="button" className={actionButton}
                aria-label={item.title} aria-pressed={sharedHeadingLevel === item.level}
                onClick={() => applyBatchStyleToSelection(selectedIds, card =>
                  card.type === 'heading' && card.level !== item.level ? { level: item.level } : null)}>
                {item.label}
              </button>)}
            </div>
          </div>
          <div role="group" aria-label="批量标题对齐" className="flex items-center justify-between gap-2">
            <span className="text-ui font-medium">标题对齐</span>
            <div className="flex items-center gap-1">
              {headingAligns.map(item => <button key={item.align} type="button" className={actionButton}
                aria-label={item.title} aria-pressed={sharedHeadingAlign === item.align}
                onClick={() => applyBatchStyleToSelection(selectedIds, card =>
                  card.type === 'heading' && card.align !== item.align ? { align: item.align } : null)}>
                {item.label}
              </button>)}
            </div>
          </div>
        </div>}
        {caps.surface ? <>
          {renderColorRow('paper')}
          {renderColorRow('strip')}
          {renderColorRow('pair')}
        </> : !caps.heading && <p className="text-meta text-(--text-secondary)">
          当前混合选择无共同外观属性，可使用下方样式复制按兼容属性应用。
        </p>}
        <div className="flex items-center gap-1.5 border-t border-(--border-chrome) pt-2.5">
          <button type="button" className={actionButton + ' flex-1 justify-center border border-(--border-card)'}
            onClick={() => { copyStyleFromSelection(selectedIds); }}>
            <Paintbrush size={13} aria-hidden="true" />复制样式
          </button>
          <button type="button" disabled={!hasCopiedStyle}
            className={actionButton + ' flex-1 justify-center border border-(--border-card)'}
            onClick={() => { pasteStyleToSelection(selectedIds); }}>
            <PaintBucket size={13} aria-hidden="true" />粘贴样式
          </button>
        </div>
      </div>
    </div>, document.body)}
  </div>;
}
