import {
  AlignHorizontalJustifyStart, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd,
  AlignHorizontalSpaceBetween, AlignVerticalSpaceBetween,
} from 'lucide-react';
import { alignCards, distributeCards, type Alignment, type Axis, type CardRect } from '../../lib/layout';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card } from '../../types/workspace';

const tools = [
  ['left', '左对齐', AlignHorizontalJustifyStart],
  ['centerX', '水平居中', AlignHorizontalJustifyCenter],
  ['right', '右对齐', AlignHorizontalJustifyEnd],
  ['top', '顶对齐', AlignVerticalJustifyStart],
  ['middleY', '垂直居中', AlignVerticalJustifyCenter],
  ['bottom', '底对齐', AlignVerticalJustifyEnd],
  ['horizontal', '水平等距', AlignHorizontalSpaceBetween],
  ['vertical', '垂直等距', AlignVerticalSpaceBetween],
] as const;

export function AlignmentBar({ freeCards, measure }: {
  freeCards: Card[]; measure: (cards: Card[]) => CardRect[];
}) {
  const ids = useWorkspaceStore(s => s.selectedCardIds);
  if (ids.length < 2) return null;
  const selectedIds = new Set(ids);
  const selected = freeCards.filter(card => selectedIds.has(card.id));
  if (selected.length < 2) return null;

  function apply(mode: Alignment | Axis) {
    const rects = measure(selected);
    if (rects.length !== selected.length) return;
    const updates = mode === 'horizontal' || mode === 'vertical'
      ? distributeCards(rects, mode) : alignCards(rects, mode);
    const { moveCards, bumpLayoutVersion } = useWorkspaceStore.getState();
    moveCards(updates, true);
    bumpLayoutVersion();
  }

  return <div role="group" aria-label="对齐与分布"
    className="absolute bottom-12 left-1/2 z-10 flex max-w-full -translate-x-1/2 items-center overflow-x-auto rounded-full border border-(--border-chrome) bg-(--bg-chrome) p-1 shadow-(--shadow-card)">
    {tools.map(([mode, label, Icon]) => <button key={mode} type="button" title={label} aria-label={label}
      disabled={(mode === 'horizontal' || mode === 'vertical') && selected.length < 3}
      className="grid size-7 shrink-0 place-items-center rounded-full text-(--text-secondary) enabled:hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary) disabled:opacity-40"
      onClick={() => apply(mode)}><Icon size={15} aria-hidden="true" /></button>)}
  </div>;
}
