import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type {
  Card,
  CardId,
  CardTint,
  CardTransactionOp,
  CardTransactionResult,
  CardType,
  HeadingCard,
  TextStyle,
} from '../types/workspace';

export interface CardStyleSnapshot {
  sourceType: CardType;
  tint?: CardTint;
  topStripColor?: string;
  transparent?: boolean;
  textStyle?: TextStyle;
  headingLevel?: 1 | 2 | 3;
  headingAlign?: 'left' | 'center' | 'right';
}

export interface CommonStyleCapabilities {
  surface: boolean;
  transparent: boolean;
  heading: boolean;
  textStyle: boolean;
}

const CLEARED_STRIP = 'none';

export function supportsSurfaceStyle(type: CardType): boolean {
  return type !== 'board';
}

export function supportsTransparentStyle(type: CardType): boolean {
  return type === 'note' || type === 'sketch';
}

export function supportsTextStyle(type: CardType): boolean {
  return type === 'heading'
    || type === 'column'
    || type === 'board'
    || type === 'todo'
    || type === 'link'
    || type === 'image'
    || type === 'document'
    || type === 'media'
    || type === 'sketch';
}

export function commonStyleCapabilities(cards: readonly Card[]): CommonStyleCapabilities {
  if (!cards.length) {
    return { surface: false, transparent: false, heading: false, textStyle: false };
  }
  return {
    surface: cards.every(card => supportsSurfaceStyle(card.type)),
    transparent: cards.every(card => supportsTransparentStyle(card.type)),
    heading: cards.every(card => card.type === 'heading'),
    textStyle: cards.every(card => supportsTextStyle(card.type)),
  };
}

function cloneTextStyle(style: TextStyle | undefined): TextStyle | undefined {
  if (!style) return undefined;
  const next: TextStyle = {};
  if (style.bold) next.bold = true;
  if (style.color) next.color = style.color;
  if (style.hl) next.hl = style.hl;
  return Object.keys(next).length ? next : undefined;
}

function sameTextStyle(a: TextStyle | undefined, b: TextStyle | undefined): boolean {
  const na = cloneTextStyle(a);
  const nb = cloneTextStyle(b);
  return Boolean(na?.bold) === Boolean(nb?.bold)
    && na?.color === nb?.color
    && na?.hl === nb?.hl;
}

/**
 * Capture only session-scoped visual appearance from a card.
 * Never copies text content, dates, labels, assets, position, size, or locks.
 */
export function captureCardStyle(card: Card): CardStyleSnapshot {
  const snapshot: CardStyleSnapshot = { sourceType: card.type };
  if (supportsSurfaceStyle(card.type)) {
    snapshot.tint = card.tint ?? 'default';
    snapshot.topStripColor = card.topStripColor ?? CLEARED_STRIP;
  }
  if (supportsTransparentStyle(card.type)) {
    snapshot.transparent = card.transparent === true;
  }
  if (supportsTextStyle(card.type)) {
    snapshot.textStyle = cloneTextStyle(card.textStyle);
  }
  if (card.type === 'heading') {
    snapshot.headingLevel = card.level;
    snapshot.headingAlign = card.align;
  }
  return snapshot;
}

/**
 * Produce a minimal compatible style patch for the target card.
 * Returns null when no compatible visual attribute would change.
 */
export function buildCompatibleStylePatch(card: Card, snapshot: CardStyleSnapshot): Partial<Card> | null {
  const patch: Partial<Card> = {};
  if (supportsSurfaceStyle(card.type)) {
    if (snapshot.tint !== undefined && (card.tint ?? 'default') !== snapshot.tint) {
      patch.tint = snapshot.tint;
    }
    if (snapshot.topStripColor !== undefined && (card.topStripColor ?? CLEARED_STRIP) !== snapshot.topStripColor) {
      patch.topStripColor = snapshot.topStripColor;
    }
  }
  if (supportsTransparentStyle(card.type) && snapshot.transparent !== undefined) {
    if (Boolean(card.transparent) !== snapshot.transparent) {
      patch.transparent = snapshot.transparent;
    }
  }
  if (supportsTextStyle(card.type) && supportsTextStyle(snapshot.sourceType)) {
    if (!sameTextStyle(card.textStyle, snapshot.textStyle)) {
      patch.textStyle = cloneTextStyle(snapshot.textStyle);
    }
  }
  if (card.type === 'heading' && snapshot.sourceType === 'heading') {
    const headingPatch = patch as Partial<HeadingCard>;
    if (snapshot.headingLevel !== undefined && card.level !== snapshot.headingLevel) {
      headingPatch.level = snapshot.headingLevel;
    }
    if (snapshot.headingAlign !== undefined && card.align !== snapshot.headingAlign) {
      headingPatch.align = snapshot.headingAlign;
    }
  }
  return Object.keys(patch).length ? patch : null;
}

let copiedStyle: CardStyleSnapshot | null = null;
const listeners = new Set<() => void>();
let stylePasteGuardUntil = 0;

function notify() {
  for (const listener of listeners) listener();
}

export function subscribeCardStyleClipboard(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getCopiedCardStyle(): CardStyleSnapshot | null {
  return copiedStyle ? { ...copiedStyle, textStyle: cloneTextStyle(copiedStyle.textStyle) } : null;
}

export function hasCopiedCardStyle(): boolean {
  return copiedStyle !== null;
}

export function setCopiedCardStyle(snapshot: CardStyleSnapshot | null): void {
  copiedStyle = snapshot ? { ...snapshot, textStyle: cloneTextStyle(snapshot.textStyle) } : null;
  notify();
}

export function clearCopiedCardStyle(): void {
  if (copiedStyle === null) return;
  copiedStyle = null;
  notify();
}

export function markStylePasteHandled(): void {
  stylePasteGuardUntil = Date.now() + 80;
}

export function consumeStylePasteHandled(): boolean {
  if (!stylePasteGuardUntil) return false;
  const active = Date.now() <= stylePasteGuardUntil;
  stylePasteGuardUntil = 0;
  return active;
}

export function copyStyleFromSelection(cardIds?: readonly CardId[]): CardStyleSnapshot | null {
  const state = useWorkspaceStore.getState();
  const ids = cardIds ?? state.selectedCardIds;
  const source = ids.map(id => state.cards[id]).find((card): card is Card => Boolean(card));
  if (!source) return null;
  const snapshot = captureCardStyle(source);
  setCopiedCardStyle(snapshot);
  return snapshot;
}

export function applyBatchStyleToSelection(
  cardIds: readonly CardId[],
  patchForCard: (card: Card) => Partial<Card> | null,
): CardTransactionResult | null {
  const state = useWorkspaceStore.getState();
  const uniqueIds = [...new Set(cardIds)];
  const ops: CardTransactionOp[] = [];
  for (const cardId of uniqueIds) {
    const card = state.cards[cardId];
    if (!card) continue;
    const patch = patchForCard(card);
    if (patch && Object.keys(patch).length) {
      ops.push({ op: 'update', cardId, patch });
    }
  }
  if (!ops.length) return null;
  return state.commitCardTransaction(ops);
}

export function pasteStyleToSelection(cardIds?: readonly CardId[]): CardTransactionResult | null {
  const snapshot = copiedStyle;
  if (!snapshot) return null;
  const state = useWorkspaceStore.getState();
  const ids = cardIds ?? state.selectedCardIds;
  return applyBatchStyleToSelection(ids, card => buildCompatibleStylePatch(card, snapshot));
}
