import { useEffect, useState } from 'react';
import { compressImageBlob } from '../lib/imageCompress';
import { deleteAsset, putAsset } from '../lib/idb';
import { canvasPasteBlocked, resolveClipboardRoute } from '../lib/cardCommands';
import { findDuplicateLinkCards, locateExistingCard, type DuplicateLinkMatch } from '../lib/linkIdentity';
import {
  classifySmartPaste, commitSmartPaste, plainTextPastePending, takePlainTextPaste, type SmartPasteIntent,
} from '../lib/smartPaste';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { canvasActions, canvasPoint, type CanvasRef } from './useCanvasViewport';
import { snapToGrid, type Point } from '../lib/geometry';

export { pastedURL } from '../lib/smartPaste';

export interface Placement extends Point { boardId: string; columnId: string | null }

interface PendingDuplicatePaste {
  intent: Extract<SmartPasteIntent, { kind: 'link' | 'media' }>;
  placement: Placement;
  originBoardId: string;
  matches: DuplicateLinkMatch[];
}

export function centerPlacement(ref: CanvasRef): Placement {
  return { ...snapToGrid(canvasActions(ref).getViewportCenterWorld()), boardId: useWorkspaceStore.getState().activeBoardId, columnId: null };
}

export function dropPlacement(root: HTMLDivElement, target: Element | null, x: number, y: number): Placement | null {
  if (!target || !root.contains(target) || target.closest('[data-canvas-overlay]')) return null;
  const state = useWorkspaceStore.getState();
  const columnId = target.closest<HTMLElement>('[data-column-id]')?.dataset.columnId ?? null;
  const point = canvasPoint(root, x, y);
  return { ...(columnId === null ? snapToGrid(point) : point), boardId: state.activeBoardId, columnId };
}

export async function addImage(file: File, placement: Placement | { cardId: string }, compress: typeof compressImageBlob = compressImageBlob) {
  const blob = await compress(file);
  const url = URL.createObjectURL(blob);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    const width = image.naturalWidth, height = image.naturalHeight;
    if (!width || !height) throw new Error('Invalid image dimensions');
    const id = crypto.randomUUID();
    await putAsset({ id, mimeType: blob.type || file.type, blob, width, height, createdAt: Date.now() });
    const state = useWorkspaceStore.getState();
    try {
      const data = { assetId: id, naturalWidth: width, naturalHeight: height };
      if ('cardId' in placement) {
        const current = state.cards[placement.cardId];
        if (current?.type !== 'image' || current.assetId) throw new Error('Image slot unavailable');
        state.updateCard(current.id, data);
        const saved = useWorkspaceStore.getState().cards[current.id];
        if (saved?.type !== 'image' || saved.assetId !== id) throw new Error('Image not attached');
        return;
      }
      const card = state.createCard('image', { ...placement, initialData: { ...data, width: Math.min(width, 400) } });
      if (state.activeBoardId === placement.boardId) state.selectCards([card]);
    } catch (error) {
      await deleteAsset(id);
      throw error;
    }
  } finally { URL.revokeObjectURL(url); }
}

export async function addImageFiles(files: File[], placement: Placement, compress: typeof compressImageBlob = compressImageBlob) {
  const failed: string[] = [];
  // Preserve file order when appending a batch into a column.
  for (const file of files.filter(f => f.type.startsWith('image/'))) {
    try {
      await addImage(file, placement, compress);
    } catch { failed.push(file.name || 'Clipboard image'); }
  }
  return failed.length ? 'Could not add ' + failed.join(', ') : null;
}

export function useExternalDrop(canvasRef: CanvasRef) {
  const [error, setError] = useState<string | null>(null);
  const [pendingDuplicate, setPendingDuplicate] = useState<PendingDuplicatePaste | null>(null);

  useEffect(() => {
    const root = canvasRef.current;
    if (!root) return;
    let mounted = true;
    function importFiles(files: File[], placement: Placement) {
      setError(null);
      setPendingDuplicate(null);
      void addImageFiles(files, placement, compressImageBlob).then(message => { if (mounted) setError(message); });
    }
    function dragover(event: DragEvent) {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    }
    function drop(event: DragEvent) {
      if (!root || !event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      const placement = dropPlacement(root, event.target instanceof Element ? event.target : null, event.clientX, event.clientY);
      if (placement) importFiles([...event.dataTransfer.files], placement);
    }
    function paste(event: ClipboardEvent) {
      const data = event.clipboardData;
      if (!root || !data || event.defaultPrevented || canvasPasteBlocked(event.target)) return;
      if (event.target instanceof Element && event.target !== document.body && !root.contains(event.target)) return;
      const plain = plainTextPastePending();
      const files = [...data.files].filter(file => file.type.startsWith('image/'));
      if (!plain && !files.length) {
        for (const item of data.items) {
          const file = item.kind === 'file' && item.type.startsWith('image/') ? item.getAsFile() : null;
          if (file) files.push(file);
        }
      }
      const text = data.getData('text/plain') || data.getData('text/uri-list');
      const html = plain ? '' : data.getData('text/html');
      const route = resolveClipboardRoute({
        hasInternalCards: false,
        plain,
        fileTypes: files.map(file => file.type),
        text,
        html,
      });
      if (route === 'image-files' && files.length) {
        event.preventDefault();
        importFiles(files, centerPlacement(canvasRef));
        return;
      }
      if (route !== 'plain-text' && route !== 'smart-paste') return;
      const intent = classifySmartPaste(text, { plain: route === 'plain-text', html: route === 'plain-text' ? undefined : html });
      if (!intent) return;
      takePlainTextPaste();
      event.preventDefault();
      const placement = centerPlacement(canvasRef);
      if (route === 'smart-paste' && (intent.kind === 'link' || intent.kind === 'media')) {
        const matches = findDuplicateLinkCards(useWorkspaceStore.getState(), intent.url);
        if (matches.length > 0) {
          setPendingDuplicate({ intent, placement, originBoardId: placement.boardId, matches });
          setError(null);
          return;
        }
      }
      setPendingDuplicate(null);
      commitSmartPaste(intent, placement);
      setError(null);
    }
    root.addEventListener('dragover', dragover);
    root.addEventListener('drop', drop);
    document.addEventListener('paste', paste);
    return () => {
      mounted = false;
      root.removeEventListener('dragover', dragover);
      root.removeEventListener('drop', drop);
      document.removeEventListener('paste', paste);
    };
  }, [canvasRef]);

  useEffect(() => {
    if (!pendingDuplicate) return;
    const unsubscribe = useWorkspaceStore.subscribe((state, previous) => {
      if (state.activeBoardId !== pendingDuplicate.originBoardId) {
        setPendingDuplicate(null);
        return;
      }
      if (state.cards === previous.cards && state.boards === previous.boards) return;
      const liveMatches = findDuplicateLinkCards(state, pendingDuplicate.intent.url);
      setPendingDuplicate(current => (current ? { ...current, matches: liveMatches } : null));
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
      event.stopPropagation();
      event.preventDefault();
      setPendingDuplicate(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      unsubscribe();
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [pendingDuplicate]);

  useEffect(() => {
    const root = canvasRef.current;
    if (!root || !pendingDuplicate) return;

    let handled = false;
    const panel = document.createElement('div');
    panel.dataset.canvasOverlay = 'true';
    panel.dataset.duplicateLinkPrompt = 'true';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', '重复链接提示');
    panel.className = 'tool-popover absolute bottom-16 left-1/2 z-30 flex w-[min(28rem,calc(100%-2rem))] -translate-x-1/2 flex-wrap items-center justify-between gap-2.5 p-3 text-ui text-(--text-primary)';
    const stop = (event: Event) => event.stopPropagation();
    panel.addEventListener('pointerdown', stop);
    panel.addEventListener('dblclick', stop);

    const copy = document.createElement('div');
    copy.className = 'min-w-0 flex-1 space-y-0.5';
    const heading = document.createElement('p');
    heading.className = 'text-ui font-medium';
    const primary = pendingDuplicate.matches[0];
    heading.textContent = primary ? '工作区已收藏相同链接' : '原收藏卡片已删除';
    copy.appendChild(heading);

    const detail = document.createElement('p');
    detail.className = 'truncate text-meta text-(--text-secondary)';
    detail.textContent = primary
      ? primary.title + ' · ' + primary.location + (pendingDuplicate.matches.length > 1 ? '（共 ' + pendingDuplicate.matches.length + ' 处）' : '')
      : '可直接保存为新卡片，或取消本次粘贴';
    copy.appendChild(detail);
    panel.appendChild(copy);

    const actions = document.createElement('div');
    actions.className = 'flex shrink-0 flex-wrap items-center gap-1.5';

    if (primary) {
      const locateBtn = document.createElement('button');
      locateBtn.type = 'button';
      locateBtn.className = 'dialog-action dialog-primary px-2.5 py-1 text-meta';
      locateBtn.textContent = '定位旧卡';
      locateBtn.addEventListener('click', () => {
        if (handled) return;
        const live = findDuplicateLinkCards(useWorkspaceStore.getState(), pendingDuplicate.intent.url);
        const target = live.find(item => item.card.id === primary.card.id) ?? live[0];
        if (!target) {
          setPendingDuplicate(current => (current ? { ...current, matches: [] } : null));
          return;
        }
        handled = true;
        setPendingDuplicate(null);
        locateExistingCard(target.card.id, canvasRef);
      });
      actions.appendChild(locateBtn);
    }

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = (primary ? 'dialog-action' : 'dialog-action dialog-primary') + ' px-2.5 py-1 text-meta';
    saveBtn.textContent = '继续保存';
    saveBtn.addEventListener('click', () => {
      if (handled) return;
      handled = true;
      const currentState = useWorkspaceStore.getState();
      setPendingDuplicate(null);
      if (currentState.activeBoardId !== pendingDuplicate.originBoardId) return;
      commitSmartPaste(pendingDuplicate.intent, pendingDuplicate.placement);
    });
    actions.appendChild(saveBtn);

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'dialog-action px-2 py-1 text-meta';
    cancelBtn.textContent = '取消';
    cancelBtn.addEventListener('click', () => {
      if (handled) return;
      handled = true;
      setPendingDuplicate(null);
    });
    actions.appendChild(cancelBtn);

    panel.appendChild(actions);
    root.appendChild(panel);
    return () => {
      panel.remove();
    };
  }, [canvasRef, pendingDuplicate]);

  return error;
}
