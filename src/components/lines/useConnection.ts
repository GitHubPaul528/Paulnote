import { useCallback, useEffect, useEffectEvent, useState, type RefObject } from 'react';
import type { Rect } from '../../lib/geometry';
import { facingSides, nearestAnchor } from '../../lib/lineRouting';
import { canvasPoint } from '../../hooks/useCanvasViewport';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { CardId } from '../../types/workspace';
import type { ContextMenuRequest } from '../canvas/ContextMenu';

export function useConnection(svg: RefObject<SVGSVGElement | null>, board: string, source: CardId | null, rects: Map<CardId, Rect>) {
  const [cursor, setCursor] = useState<{ x: number; y: number; target?: string; dragging?: boolean } | null>(null);
  const [menu, setMenu] = useState<ContextMenuRequest | null>(null);
  const close = useCallback(() => {
    setMenu(null);
    setCursor(null);
    useWorkspaceStore.getState().startConnecting(null);
  }, []);

  const connect = useEffectEvent((fromCardId: string, toCardId: string, point: { x: number; y: number }, dragging: boolean) => {
    const state = useWorkspaceStore.getState();
    const from = rects.get(fromCardId), to = rects.get(toCardId);
    if (!dragging || !from || !to) {
      state.createLine(fromCardId, toCardId);
      return;
    }
    const endAnchor = nearestAnchor(to, point, facingSides(to, from));
    state.commitCardTransaction([{ op: 'createLine', fromCardId, toCardId, patch: { endAnchor } }]);
  });

  useEffect(() => {
    if (!source) { setCursor(null); setMenu(null); }
  }, [source]);

  useEffect(() => {
    const world = svg.current?.parentElement;
    const canvas = world?.closest<HTMLElement>('[data-canvas-root]');
    if (!world || !canvas || menu) return;
    let drag: { pointer: number; id: string; x: number; y: number; moved: boolean } | undefined;
    const state = useWorkspaceStore.getState;
    const inCanvas = (el: EventTarget | null): el is Element =>
      el instanceof Element && (el === canvas || world.contains(el));
    const cardAt = (el: Element) => el.closest<HTMLElement>('[data-card-id]')?.dataset.cardId;
    const drop = (event: MouseEvent, el: Element | null, dragging = false) => {
      const from = state().connectingFromCardId;
      if (!from || !inCanvas(el) || state().cards[from]?.boardId !== board) return close();
      const id = cardAt(el);
      const point = canvasPoint(canvas, event.clientX, event.clientY);
      if (id) {
        if (from !== id) connect(from, id, point, dragging);
        close();
      } else {
        const x = event.clientX, y = event.clientY;
        setCursor({ x, y });
        setMenu({ x, y, world: point, cardId: null });
      }
    };
    const down = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      if (event.button !== 0 || !inCanvas(event.target)) {
        if (state().connectingFromCardId) close();
        return;
      }
      if (state().connectingFromCardId) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const button = event.target.closest<HTMLElement>('[data-connect-from]');
      const id = button?.dataset.connectFrom;
      if (!button || !id) return;
      button.setPointerCapture(event.pointerId);
      drag = { pointer: event.pointerId, id, x: event.clientX, y: event.clientY, moved: false };
    };
    const move = (event: PointerEvent) => {
      if (!event.isPrimary || (drag && event.pointerId !== drag.pointer)) return;
      const x = event.clientX, y = event.clientY;
      if (drag && !drag.moved && Math.hypot(x - drag.x, y - drag.y) >= 4) {
        drag.moved = true;
        state().startConnecting(drag.id);
      }
      if (!state().connectingFromCardId) return;
      const hit = document.elementFromPoint(x, y);
      setCursor(inCanvas(hit) ? { x, y, target: cardAt(hit), dragging: drag?.moved } : null);
    };
    const up = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointer) return;
      const current = drag;
      drag = undefined;
      if (!current.moved) return;
      // The captured button gets a synthetic click even when released over empty space.
      const swallow = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); };
      window.addEventListener('click', swallow, true);
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
      if (state().connectingFromCardId === current.id) drop(event, document.elementFromPoint(event.clientX, event.clientY), true);
    };
    const click = (event: MouseEvent) => {
      if (!state().connectingFromCardId || !inCanvas(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      drop(event, event.target);
    };
    const cancel = () => {
      drag = undefined;
      if (state().connectingFromCardId) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Keep the pointer id until release to consume the captured button click.
      if (drag) drag.moved = true;
      if (state().connectingFromCardId) close();
    };
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    window.addEventListener('pointerdown', down, options);
    canvas.addEventListener('click', click, options);
    window.addEventListener('pointermove', move, options);
    window.addEventListener('pointerup', up, options);
    window.addEventListener('pointercancel', cancel, options);
    window.addEventListener('blur', cancel, { signal: controller.signal });
    window.addEventListener('keydown', escape, options);
    return () => controller.abort();
  }, [svg, board, menu, close]);
  return { cursor, menu, close };
}
