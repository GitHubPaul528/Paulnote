import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { clampZoom, rectFromPoints, rectsIntersect, screenToWorld, zoomAroundPoint, type Point, type Rect } from '../lib/geometry';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { Viewport } from '../types/workspace';

export type CanvasRef = RefObject<HTMLDivElement | null>;
export const zoomPresets = [0.25, 0.5, 0.75, 1, 1.5] as const;
const initialView: Viewport = { x: 0, y: 0, zoom: 1 };
export function currentViewport() {
  const s = useWorkspaceStore.getState();
  return s.boards[s.activeBoardId]?.viewport ?? initialView;
}

function apply(view: Viewport) {
  const state = useWorkspaceStore.getState();
  state.setViewport(state.activeBoardId, view);
}

export function canvasPoint(root: Element, clientX: number, clientY: number) {
  const rect = root.getBoundingClientRect();
  return screenToWorld(clientX - rect.left, clientY - rect.top, currentViewport());
}

export function fittedViewport(bounds: Rect, width: number, height: number): Viewport {
  const zoom = clampZoom(Math.min(Math.max(1, width - 64) / Math.max(1, bounds.width),
    Math.max(1, height - 64) / Math.max(1, bounds.height)));
  return { zoom, x: width / 2 - (bounds.x + bounds.width / 2) * zoom,
    y: height / 2 - (bounds.y + bounds.height / 2) * zoom };
}

function renderedCards(root: Element) {
  return [...root.querySelectorAll<HTMLElement>('[data-canvas-world] [data-card-id]')]
    .filter(el => el.getClientRects().length > 0);
}

export function canvasActions(canvasRef: CanvasRef) {
  function setZoom(zoom: number) {
    const root = canvasRef.current;
    if (root && Number.isFinite(zoom)) apply(zoomAroundPoint(root.clientWidth / 2, root.clientHeight / 2, zoom, currentViewport()));
  }
  function fitToContent(bounds?: Rect) {
    const root = canvasRef.current;
    if (!root) return;
    if (!bounds) {
      const rects = renderedCards(root).map(el => el.getBoundingClientRect());
      if (!rects.length) { apply({ ...initialView }); return; }
      const edges = rects.reduce<Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>>((box, r) => ({
        left: Math.min(box.left, r.left), top: Math.min(box.top, r.top),
        right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom),
      }), rects[0]);
      bounds = rectFromPoints(canvasPoint(root, edges.left, edges.top), canvasPoint(root, edges.right, edges.bottom));
    }
    apply(fittedViewport(bounds, root.clientWidth, root.clientHeight));
  }
  function getViewportCenterWorld() {
    const root = canvasRef.current;
    return screenToWorld((root?.clientWidth ?? 0) / 2, (root?.clientHeight ?? 0) / 2, currentViewport());
  }
  return { setZoom, fitToContent, getViewportCenterWorld, zoomIn: () => setZoom(currentViewport().zoom * 1.25),
    zoomOut: () => setZoom(currentViewport().zoom / 1.25), resetZoom: () => setZoom(1) };
}

export function isCanvasBackground(target: EventTarget | null, root: HTMLElement) {
  if (target === root) return true;
  if (!(target instanceof Element) || !root.contains(target) || !target.closest('[data-canvas-world]')) return false;
  return !target.closest('[data-card-id], [data-column-id], [data-line-id], svg, button, input, textarea, select, a, [contenteditable], [role="toolbar"]');
}

type Gesture = { id: number; boardId: string; mode: 'pan' | 'select'; clearOnClick: boolean; additive: boolean; initialSelection: string[]; start: Point; viewport: Viewport };

export function useCanvasViewport(canvasRef: CanvasRef, spaceHeld = false, panDefault = false) {
  const viewport = useWorkspaceStore(s => s.boards[s.activeBoardId]?.viewport ?? initialView);
  const panMode = panDefault !== spaceHeld;
  const gesture = useRef<Gesture | null>(null);
  const [selectionBox, setSelectionBox] = useState<Rect | null>(null);
  const [panning, setPanning] = useState(false);
  useEffect(() => {
    const root = canvasRef.current;
    if (!root) return;
    function wheel(event: WheelEvent) {
      if (!root || event.defaultPrevented || (event.target instanceof Element && event.target.closest('[data-canvas-overlay]'))) return;
      event.preventDefault();
      const rect = root.getBoundingClientRect();
      const view = currentViewport();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
      if (event.metaKey || event.ctrlKey) {
        const zoom = view.zoom * Math.exp(-event.deltaY * unit * 0.003);
        apply(zoomAroundPoint(event.clientX - rect.left, event.clientY - rect.top, zoom, view));
      } else {
        apply({ ...view, x: view.x - event.deltaX * unit, y: view.y - event.deltaY * unit });
      }
    }
    root.addEventListener('wheel', wheel, { passive: false });
    return () => root.removeEventListener('wheel', wheel);
  }, [canvasRef]);

  function clearGesture(event: PointerEvent<HTMLDivElement>) {
    if (gesture.current?.id !== event.pointerId) return;
    gesture.current = null;
    setSelectionBox(null);
    setPanning(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function onPointerDownCapture(event: PointerEvent<HTMLDivElement>) {
    const root = event.currentTarget;
    if (gesture.current || event.button > 1 || (event.target instanceof Element && event.target.closest('[data-canvas-overlay]'))) return;
    const empty = isCanvasBackground(event.target, root);
    if (!empty && !spaceHeld && event.button !== 1) return;
    const state = useWorkspaceStore.getState();
    const mode = event.button === 1 || panMode ? 'pan' : 'select';
    const additive = mode === 'select' && event.shiftKey;
    gesture.current = { id: event.pointerId, boardId: state.activeBoardId, mode, additive,
      clearOnClick: empty && event.button === 0 && !spaceHeld && !event.shiftKey,
      initialSelection: additive ? state.selectedCardIds : [],
      start: { x: event.clientX, y: event.clientY }, viewport: currentViewport() };
    root.setPointerCapture(event.pointerId);
    root.focus({ preventScroll: true });
    if (empty) globalThis.getSelection?.()?.removeAllRanges();
    if (empty && mode === 'select' && !additive) state.clearSelection();
    setPanning(mode === 'pan');
    event.preventDefault();
    event.stopPropagation();
  }
  function drag(event: PointerEvent<HTMLDivElement>, finish: boolean) {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    if (g.boardId !== useWorkspaceStore.getState().activeBoardId) { clearGesture(event); return; }
    const root = event.currentTarget;
    const end = { x: event.clientX, y: event.clientY };
    const box = rectFromPoints(g.start, end);
    const dragged = box.width >= 3 || box.height >= 3;
    if (g.mode === 'pan') {
      if (finish && !dragged && g.clearOnClick) useWorkspaceStore.getState().clearSelection();
      const view = { ...g.viewport, x: g.viewport.x + end.x - g.start.x, y: g.viewport.y + end.y - g.start.y };
      const current = currentViewport();
      if (view.x !== current.x || view.y !== current.y) apply(view);
    } else if (finish) {
      if (dragged) {
        const hits = renderedCards(root).filter(el => rectsIntersect(box, el.getBoundingClientRect())).map(el => el.dataset.cardId!);
        useWorkspaceStore.getState().selectCards(g.additive ? [...g.initialSelection, ...hits] : hits);
      }
    } else if (dragged) {
      const rect = root.getBoundingClientRect();
      setSelectionBox({ ...box, x: box.x - rect.left, y: box.y - rect.top });
    }
    event.stopPropagation();
    if (finish) clearGesture(event);
  }
  return { ...canvasActions(canvasRef), viewport, panMode, panning, selectionBox,
    pointerHandlers: { onPointerDownCapture, onPointerMoveCapture: (e: PointerEvent<HTMLDivElement>) => drag(e, false),
      onPointerUpCapture: (e: PointerEvent<HTMLDivElement>) => drag(e, true),
      onPointerCancel: clearGesture, onLostPointerCapture: clearGesture } };
}
