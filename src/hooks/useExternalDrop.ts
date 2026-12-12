import { useEffect, useState } from 'react';
import { resolveMediaLink, suggestedMediaTitle } from '../lib/mediaEmbed';
import { clipboardTitle } from '../lib/mediaTitle';
import { fillMediaTitle } from '../store/mediaTitles';
import { compressImageBlob } from '../lib/imageCompress';
import { deleteAsset, putAsset } from '../lib/idb';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { canvasActions, canvasPoint, type CanvasRef } from './useCanvasViewport';
import { isTypingTarget } from './useKeyboardShortcuts';
import { snapToGrid, type Point } from '../lib/geometry';

export interface Placement extends Point { boardId: string; columnId: string | null }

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

export function pastedURL(text: string): string | null {
  const trimmed = text.trim();
  if (!/^https?:\/\//i.test(trimmed) || /\s/.test(trimmed)) return null;
  try { return new URL(trimmed).hostname ? trimmed : null; }
  catch { return null; }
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
  useEffect(() => {
    const root = canvasRef.current;
    if (!root) return;
    let mounted = true;
    function importFiles(files: File[], placement: Placement) {
      setError(null);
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
      if (!root || !data || event.defaultPrevented || isTypingTarget(event.target) || isTypingTarget(document.activeElement)) return;
      if (event.target instanceof Element && event.target !== document.body && !root.contains(event.target)) return;
      const files = [...data.files].filter(file => file.type.startsWith('image/'));
      if (!files.length) {
        for (const item of data.items) {
          const file = item.kind === 'file' && item.type.startsWith('image/') ? item.getAsFile() : null;
          if (file) files.push(file);
        }
      }
      const url = pastedURL(data.getData('text/plain') || data.getData('text/uri-list'));
      if (!files.length && !url) return;
      event.preventDefault();
      const placement = centerPlacement(canvasRef);
      if (files.length) importFiles(files, placement);
      else if (url) {
        const state = useWorkspaceStore.getState();
        const media = resolveMediaLink(url);
        const title = clipboardTitle(data.getData('text/html'), new URL(url).href)
          || (media?.provider === 'direct' ? suggestedMediaTitle(media) : media ? '' : new URL(url).hostname);
        const id = state.createCard('link', { ...placement, initialData: { url, title, autoTitle: true } });
        if (media && !title) void fillMediaTitle(id, media);
        state.selectCards([id]);
        setError(null);
      }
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
  return error;
}
