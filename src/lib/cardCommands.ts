import {
  armCardClipboardStamp, copyCardsToClipboard, hasCopiedCards, pasteCardsToBoard, shouldPasteInternalCards,
} from './cardClipboard';
import { canCopyCard } from './cardCopies';
import { GRID_STEP, snapToGrid, type Point, type Rect } from './geometry';
import { addAssetIfAbsent, deleteAsset, getWorkspaceMeta, referencedAssets, setWorkspaceMeta } from './idb';
import {
  canvasCenterPlacement, classifySmartPaste, commitSmartPaste, type SmartPastePlacement,
} from './smartPaste';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import {
  LOCAL_VIEW_PREFS_META_KEY,
  type AssetId,
  type BoardId,
  type Card,
  type CardId,
  type CardTransactionOp,
  type CardTransactionOptions,
  type CardTransactionResult,
  type CardType,
  type LocalViewPreferences,
  type StoredAsset,
} from '../types/workspace';

export type ShortcutEventLike = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing' | 'target'
> & { keyCode?: number };

export function isComposingEvent(event: Pick<ShortcutEventLike, 'isComposing' | 'keyCode'>): boolean {
  return Boolean(event.isComposing || event.keyCode === 229);
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || !('closest' in target) || typeof target.closest !== 'function') return false;
  if (target.closest('input, textarea, select, [role="textbox"]')) return true;
  const editor = target.closest('[contenteditable]');
  return Boolean(editor && editor.getAttribute('contenteditable') !== 'false');
}

export function hasActiveTextSelection(): boolean {
  const value = globalThis.getSelection?.()?.toString?.();
  return typeof value === 'string' && value.length > 0;
}

export function hasOpenModalOverlay(target?: EventTarget | null, options?: { ignoreMenu?: boolean }): boolean {
  const selector = options?.ignoreMenu ? 'dialog[open], [role="dialog"]' : 'dialog[open], [role="dialog"], [role="menu"]';
  const targetSelector = options?.ignoreMenu ? 'dialog, [role="dialog"]' : 'dialog, [role="dialog"], [role="menu"]';
  if (typeof document !== 'undefined' && document.querySelector(selector)) return true;
  return typeof Element !== 'undefined' && target instanceof Element && Boolean(target.closest(targetSelector));
}

export function canvasPasteBlocked(target: EventTarget | null, options?: { ignoreMenu?: boolean }): boolean {
  if (isTypingTarget(target)) return true;
  if (typeof document === 'undefined') return false;
  if (isTypingTarget(document.activeElement)) return true;
  return hasOpenModalOverlay(target, options);
}

/** Blank-canvas paste-as-text chord (Cmd/Ctrl+Shift+V). Editors, dialogs and IME keep system behavior. */
export function isPlainPasteChord(event: ShortcutEventLike): boolean {
  if (isComposingEvent(event) || event.altKey) return false;
  if (!(event.metaKey || event.ctrlKey) || !event.shiftKey) return false;
  return event.key.toLowerCase() === 'v';
}

export type ClipboardRoute = 'plain-text' | 'image-files' | 'internal-cards' | 'smart-paste' | 'none';

export function resolveClipboardRoute(input: {
  hasInternalCards: boolean;
  plain: boolean;
  fileTypes: readonly string[];
  text: string;
  html: string;
}): ClipboardRoute {
  if (input.plain) {
    return classifySmartPaste(input.text, { plain: true }) ? 'plain-text' : 'none';
  }
  if (input.fileTypes.some(type => type.startsWith('image/'))) return 'image-files';
  if (shouldPasteInternalCards(input.hasInternalCards, input.fileTypes, input.text, input.html)) {
    return 'internal-cards';
  }
  return classifySmartPaste(input.text, { html: input.html }) ? 'smart-paste' : 'none';
}

export interface AssetRollbackScope {
  stage: (asset: StoredAsset) => Promise<AssetId>;
  rollback: () => Promise<void>;
  stagedIds: () => AssetId[];
}

class AssetConflictError extends Error {
  readonly assetId: AssetId;
  readonly index: number;
  constructor(assetId: AssetId, index = -1) {
    super('Asset id already exists: ' + assetId);
    this.name = 'AssetConflictError';
    this.assetId = assetId;
    this.index = index;
  }
}

export async function withStagedAssets<T>(run: (scope: AssetRollbackScope) => Promise<T>): Promise<T> {
  const staged: AssetId[] = [];
  const scope: AssetRollbackScope = {
    async stage(asset) {
      if (staged.includes(asset.id) || useWorkspaceStore.getState().hasAssetReference(asset.id)) {
        throw new AssetConflictError(asset.id, staged.length);
      }
      const inserted = await addAssetIfAbsent(asset);
      if (!inserted) {
        throw new AssetConflictError(asset.id, staged.length);
      }
      staged.push(asset.id);
      return asset.id;
    },
    async rollback() {
      if (!staged.length) return;
      const live = referencedAssets(useWorkspaceStore.getState());
      const toRemove = [...new Set(staged)].filter(id => !live.has(id));
      staged.length = 0;
      await Promise.all(toRemove.map(id => deleteAsset(id).catch(() => undefined)));
    },
    stagedIds() {
      return [...staged];
    },
  };
  try {
    return await run(scope);
  } catch (error) {
    await scope.rollback();
    throw error;
  }
}

export async function commitCardsWithAssets(
  assets: readonly StoredAsset[],
  buildOps: (stagedIds: AssetId[]) => readonly CardTransactionOp[],
  options?: CardTransactionOptions,
): Promise<CardTransactionResult> {
  try {
    return await withStagedAssets(async scope => {
      const ids: AssetId[] = [];
      for (const asset of assets) ids.push(await scope.stage(asset));
      const result = useWorkspaceStore.getState().commitCardTransaction(buildOps(ids), options);
      if (!result.ok) await scope.rollback();
      return result;
    });
  } catch (error) {
    if (error instanceof AssetConflictError) {
      return {
        ok: false,
        error: 'ASSET_CONFLICT',
        failedIndex: error.index,
        message: error.message,
      };
    }
    throw error;
  }
}

export function resolvePastePlacement(anchorWorldPoint?: Point, boardId?: BoardId): SmartPastePlacement | null {
  const state = useWorkspaceStore.getState();
  const targetBoardId = boardId ?? state.activeBoardId;
  if (anchorWorldPoint) {
    if (!Number.isFinite(anchorWorldPoint.x) || !Number.isFinite(anchorWorldPoint.y)) return null;
    return { ...snapToGrid(anchorWorldPoint), boardId: targetBoardId, columnId: null };
  }
  const center = canvasCenterPlacement();
  if (!center) return null;
  return { ...center, boardId: targetBoardId };
}

export type PlainTextPasteResult =
  | { ok: true; cardId: CardId; placement: SmartPastePlacement }
  | { ok: false; reason: 'UNAVAILABLE' | 'PERMISSION_DENIED' | 'EMPTY' | 'BLOCKED' | 'BOARD_CHANGED' | 'NO_PLACEMENT' };

export async function pastePlainTextCommand(options?: {
  boardId?: BoardId;
  anchorWorldPoint?: Point;
  readText?: () => Promise<string>;
  ignoreMenu?: boolean;
}): Promise<PlainTextPasteResult> {
  const originBoardId = options?.boardId ?? useWorkspaceStore.getState().activeBoardId;
  const placement = resolvePastePlacement(options?.anchorWorldPoint, originBoardId);
  if (!placement) return { ok: false, reason: 'NO_PLACEMENT' };
  const reader = options?.readText
    ?? (typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function'
      ? () => navigator.clipboard.readText()
      : null);
  if (!reader) return { ok: false, reason: 'UNAVAILABLE' };
  let text = '';
  try {
    text = await reader();
  } catch {
    return { ok: false, reason: 'PERMISSION_DENIED' };
  }
  if (useWorkspaceStore.getState().activeBoardId !== originBoardId) {
    return { ok: false, reason: 'BOARD_CHANGED' };
  }
  if (typeof document !== 'undefined' && canvasPasteBlocked(document.activeElement, { ignoreMenu: options?.ignoreMenu })) {
    return { ok: false, reason: 'BLOCKED' };
  }
  const intent = classifySmartPaste(text, { plain: true });
  if (!intent) return { ok: false, reason: 'EMPTY' };
  const cardId = commitSmartPaste(intent, placement);
  return { ok: true, cardId, placement };
}

export function copySelectionCommand(cardIds?: readonly CardId[], options?: { armStamp?: boolean }): boolean {
  const state = useWorkspaceStore.getState();
  const ids = cardIds ?? state.selectedCardIds;
  const selected = ids.map(id => state.cards[id]).filter((card): card is Card => Boolean(card));
  if (!selected.some(canCopyCard)) return false;
  copyCardsToClipboard(selected);
  if (options?.armStamp) armCardClipboardStamp();
  return true;
}

export function pasteInternalCardsCommand(options?: { boardId?: BoardId; anchorWorldPoint?: Point }): CardId[] {
  if (!hasCopiedCards()) return [];
  const targetBoardId = options?.boardId ?? useWorkspaceStore.getState().activeBoardId;
  return pasteCardsToBoard(targetBoardId, options?.anchorWorldPoint);
}

export function createCardCommand(type: CardType, worldPoint: Point, boardId?: BoardId): CardId {
  const state = useWorkspaceStore.getState();
  const pos = snapToGrid(worldPoint);
  const id = state.createCard(type, {
    boardId: boardId ?? state.activeBoardId,
    x: pos.x,
    y: pos.y,
    ...(type === 'column' ? { initialData: { title: '分栏' } } : {}),
  });
  state.selectCards([id]);
  return id;
}

export function createConnectedCard(type: CardType, fromCardId: CardId, from: Rect, point: Point) {
  const state = useWorkspaceStore.getState();
  const boardId = state.activeBoardId;
  if (state.cards[fromCardId]?.boardId !== boardId || state.connectingFromCardId !== fromCardId) return;
  const id = crypto.randomUUID();
  const width = type === 'table' ? 324 : 240;
  const height = type === 'table' || type === 'sketch' ? 180 : type === 'column' ? 144 : 60;
  // Grow away from the source so dropping to its left doesn't cover it.
  const dx = point.x - from.x - from.width / 2;
  const dy = point.y - from.y - from.height / 2;
  const horizontal = Math.abs(dx) - from.width / 2 >= Math.abs(dy) - from.height / 2;
  const x = horizontal ? dx > 0 ? Math.max(point.x, from.x + from.width + GRID_STEP)
    : Math.min(point.x, from.x - GRID_STEP) - width : point.x - width / 2;
  const y = !horizontal ? dy > 0 ? Math.max(point.y, from.y + from.height + GRID_STEP)
    : Math.min(point.y, from.y - GRID_STEP) - height : point.y - height / 2;
  return state.commitCardTransaction([
    { op: 'create', id, cardType: type, boardId, ...snapToGrid({ x, y }),
      initialData: type === 'column' ? { title: '分栏' } : undefined },
    { op: 'createLine', fromCardId, toCardId: id },
  ], { selectCardIds: 'created' });
}

export function duplicateCardsCommand(cardIds: readonly CardId[]): CardId[] {
  if (!cardIds.length) return [];
  return useWorkspaceStore.getState().duplicateCards([...cardIds]);
}

export function deleteSelectionCommand(cardIds?: readonly CardId[]): void {
  const state = useWorkspaceStore.getState();
  if (cardIds !== undefined) {
    if (cardIds.length) state.moveCardsToTrash([...cardIds]);
    return;
  }
  if (state.selectedLineId) state.deleteLine(state.selectedLineId);
  else if (state.selectedCardIds.length) state.moveCardsToTrash(state.selectedCardIds);
}

export function moveToUnsortedCommand(cardIds: readonly CardId[]): CardTransactionResult {
  const unique = [...new Set(cardIds)];
  return useWorkspaceStore.getState().commitCardTransaction(
    unique.map(cardId => ({ op: 'update', cardId, patch: { boardId: 'unsorted', columnId: null } })),
  );
}

export function bringToFrontCommand(cardId: CardId): void {
  useWorkspaceStore.getState().bringToFront(cardId);
}

export function sendToBackCommand(cardId: CardId): void {
  useWorkspaceStore.getState().sendToBack(cardId);
}

export function startConnectingCommand(cardId: CardId): void {
  useWorkspaceStore.getState().startConnecting(cardId);
}

export function selectAllCommand(): CardId[] {
  const state = useWorkspaceStore.getState();
  const ids = Object.values(state.cards)
    .filter(card => card.boardId === state.activeBoardId && card.columnId === null)
    .map(card => card.id);
  state.selectCards(ids);
  return ids;
}

export function undoCommand(): void {
  useWorkspaceStore.getState().undo();
}

export function redoCommand(): void {
  useWorkspaceStore.getState().redo();
}

export function clearSelectionCommand(): void {
  useWorkspaceStore.getState().clearSelection();
  globalThis.getSelection?.()?.removeAllRanges();
}

export async function readLocalViewPreferences(): Promise<LocalViewPreferences> {
  const stored = await getWorkspaceMeta<LocalViewPreferences>(LOCAL_VIEW_PREFS_META_KEY);
  return stored && typeof stored === 'object' ? { ...stored } : {};
}

export async function writeLocalViewPreferences(patch: Partial<LocalViewPreferences>): Promise<LocalViewPreferences> {
  const current = await readLocalViewPreferences();
  const next: LocalViewPreferences = { ...current, ...patch };
  await setWorkspaceMeta(LOCAL_VIEW_PREFS_META_KEY, next);
  return next;
}
