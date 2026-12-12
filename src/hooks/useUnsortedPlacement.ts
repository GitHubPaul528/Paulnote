import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { worldToScreen, type Point, type Rect } from '../lib/geometry';
import type { ColumnDropRect } from '../lib/dnd';
import { commitUnsortedPlacement, resolveUnsortedPlacement } from '../lib/unsortedPlacement';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { CanvasRef } from './useCanvasViewport';

interface PlacementPreview {
  kind: 'canvas' | 'column';
  left: number;
  top: number;
  width: number;
  height: number;
}

interface MeasuredColumn extends ColumnDropRect {
  slots: Rect;
}

function measureColumn(element: HTMLElement): MeasuredColumn {
  const rect = element.getBoundingClientRect();
  return {
    columnId: element.dataset.columnId!,
    collapsed: element.dataset.collapsed === 'true',
    rect,
    slots: element.querySelector(':scope > header + div')?.getBoundingClientRect() ?? rect,
    children: Array.from(element.querySelectorAll<HTMLElement>('[data-column-child]'), slot => ({
      id: slot.dataset.columnChild!,
      rect: slot.getBoundingClientRect(),
    })),
  };
}

function insertionMarker(column: MeasuredColumn, index: number): PlacementPreview {
  const previous = column.children[index - 1]?.rect;
  const next = column.children[index]?.rect;
  const anchor = next ?? previous ?? column.slots;
  let top = anchor.y;
  if (previous && next) top = (previous.y + previous.height + next.y) / 2;
  else if (previous) top = previous.y + previous.height;
  return { kind: 'column', left: anchor.x, top: top - 1, width: anchor.width, height: 2 };
}

export function useUnsortedPlacement(canvasRef: CanvasRef) {
  const [preview, setPreview] = useState<PlacementPreview | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  function onPlacementStart(event: ReactPointerEvent<HTMLElement>, cardId: string) {
    if (event.defaultPrevented || !event.isPrimary || event.button !== 0 || cancel.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handle = event.currentTarget;
    // Flush any drawer editor that saves on blur before tracking the source card.
    handle.focus({ preventScroll: true });
    const state = useWorkspaceStore.getState();
    const card = state.cards[cardId];
    const boardId = state.activeBoardId;
    if (!state.hydrated || state.connectingFromCardId || card?.boardId !== 'unsorted' || card.columnId !== null) return;

    event.preventDefault();
    event.stopPropagation();
    const pointer = event.pointerId;
    const start = { x: event.clientX, y: event.clientY };
    const sourceHeight = handle.closest('li')?.querySelector('[data-card-id]')?.getBoundingClientRect().height ?? 0;
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let latest = start;
    let bypassSnap = event.altKey;
    let started = false;
    let frame = 0;

    function locate(client: Point, bypassSnap: boolean) {
      const current = useWorkspaceStore.getState();
      const hit = document.elementFromPoint(client.x, client.y);
      if (!handle.isConnected || !hit || !canvas?.contains(hit) || hit.closest('[data-canvas-overlay]')) return null;
      const element = hit.closest<HTMLElement>('[data-column-id]');
      const column = element ? measureColumn(element) : null;
      const bounds = canvas.getBoundingClientRect();
      const viewport = current.boards[boardId].viewport;
      const target = resolveUnsortedPlacement({ state: current, cardId, client, canvasRect: bounds, hitColumn: column, bypassSnap });
      if (!target) return null;
      let marker: PlacementPreview;
      if (target.kind === 'column') {
        marker = insertionMarker(column!, target.insertIndex);
      } else {
        const screen = worldToScreen(target.x, target.y, viewport);
        marker = { kind: 'canvas', left: bounds.left + screen.x, top: bounds.top + screen.y,
          width: card.width * viewport.zoom, height: Math.max(sourceHeight, card.minHeight ?? 0) * viewport.zoom };
      }
      return { target, marker };
    }

    function draw() {
      frame = 0;
      setPreview(locate(latest, bypassSnap)?.marker ?? null);
    }
    function scheduleDraw() {
      if (started && !frame) frame = requestAnimationFrame(draw);
    }
    function finish() {
      listeners.abort();
      unsubscribe();
      cancelAnimationFrame(frame);
      cancel.current = null;
      if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
      setPreview(null);
    }
    const unsubscribe = useWorkspaceStore.subscribe((next, previous) => {
      if (next.activeBoardId !== boardId || next.cards[cardId] !== card || !handle.isConnected) finish();
      else if (next.layoutVersion !== previous.layoutVersion) scheduleDraw();
    });

    cancel.current = finish;
    handle.setPointerCapture(pointer);
    function moved(client: Point) {
      return Math.hypot(client.x - start.x, client.y - start.y) >= 4;
    }
    window.addEventListener('pointermove', e => {
      if (e.pointerId !== pointer) return;
      latest = { x: e.clientX, y: e.clientY };
      bypassSnap = e.altKey;
      if (!started && !moved(latest)) return;
      started = true;
      scheduleDraw();
    }, options);
    window.addEventListener('pointerup', e => {
      if (e.pointerId !== pointer) return;
      const client = { x: e.clientX, y: e.clientY };
      const target = started || moved(client) ? locate(client, e.altKey)?.target : null;
      finish();
      if (target && commitUnsortedPlacement(cardId, target)) {
        canvas.focus({ preventScroll: true });
      }
    }, options);
    const cancelPointer = (e: PointerEvent) => { if (e.pointerId === pointer) finish(); };
    window.addEventListener('pointercancel', cancelPointer, options);
    handle.addEventListener('lostpointercapture', cancelPointer, options);
    window.addEventListener('blur', finish, options);
    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      finish();
    }, { ...options, capture: true });
  }

  return { onPlacementStart, preview };
}
