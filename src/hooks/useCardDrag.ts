import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { findColumnDropTarget, isOverTrashZone, type ColumnDropTarget } from '../lib/dnd';
import { screenToWorld, snapToGrid, type Point } from '../lib/geometry';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { Card, CardId } from '../types/workspace';

export interface CardDragState {
  draggingIds: CardId[];
  activeColumnDrop: ColumnDropTarget | null;
  overTrash: boolean;
  overUnsorted: boolean;
  /** World-space top-left of the card grabbed by the pointer. */
  ghostPos: Point | null;
}

const idle: CardDragState = { draggingIds: [], activeColumnDrop: null, overTrash: false, overUnsorted: false, ghostPos: null };
const EDGE_PAN_MARGIN = 48;
const controls = 'button, input, textarea, select, a, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';

export interface EdgeBounds { left: number; right: number; top: number; bottom: number }

function axisPan(depth: number): number {
  if (depth <= 0) return 0;
  const t = Math.min(1, depth / EDGE_PAN_MARGIN);
  return Math.round(4 + 14 * t * t);
}

/** Viewport translation (screen px/frame) when dragging near or beyond canvas edges. */
export function edgePanDelta(client: Point, box: EdgeBounds, overTrash: boolean): Point {
  if (overTrash) return { x: 0, y: 0 };
  const left = axisPan(box.left + EDGE_PAN_MARGIN - client.x);
  const right = axisPan(client.x - (box.right - EDGE_PAN_MARGIN));
  const top = axisPan(box.top + EDGE_PAN_MARGIN - client.y);
  const bottom = axisPan(client.y - (box.bottom - EDGE_PAN_MARGIN));
  return { x: left - right, y: top - bottom };
}

function columnTargets(canvas: HTMLElement, cards: Record<CardId, Card>) {
  // Reverse document order breaks ties in favour of the last painted sibling.
  return Array.from(canvas.querySelectorAll<HTMLElement>('[data-column-id]')).reverse().map(element => ({
    columnId: element.dataset.columnId!,
    collapsed: element.dataset.collapsed === 'true',
    rect: element.getBoundingClientRect(),
    children: Array.from(element.querySelectorAll<HTMLElement>('[data-column-child]'), slot => ({
      id: slot.dataset.columnChild!, rect: slot.getBoundingClientRect(),
    })),
  })).sort((a, b) => (cards[b.columnId]?.zIndex ?? 0) - (cards[a.columnId]?.zIndex ?? 0));
}

// Called once per workspace. Pass onDragStart to card frames and column headers.
// Previews move the measured DOM nodes, including line endpoints, without recording intermediate edits.
export function useCardDrag() {
  const [dragState, setDragState] = useState<CardDragState>(idle);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  function onDragStart(event: ReactPointerEvent<HTMLElement>, cardId?: CardId) {
    if (event.defaultPrevented || !event.isPrimary || event.button !== 0 || cancel.current) return;
    const target = event.target;
    if (!(target instanceof Element) || (target.closest(controls) && !target.closest('[data-drag-handle="true"]'))) return;
    const element = target.closest<HTMLElement>('[data-card-id]');
    const canvas = element?.closest<HTMLElement>('[data-canvas-root="true"]');
    if (!element || !canvas || (cardId && element.dataset.cardId !== cardId)) return;
    const state = useWorkspaceStore.getState();
    const card = state.cards[element.dataset.cardId!];
    if (!card || !state.hydrated || card.boardId !== state.activeBoardId || state.connectingFromCardId) return;

    const selected = state.selectedCardIds;
    const ids = event.shiftKey ? [...new Set([...selected, card.id])] : selected.includes(card.id) ? selected : [card.id];
    if (ids !== selected) state.selectCards(ids);
    const group = card.columnId === null ? ids.filter(id => {
      const member = state.cards[id];
      return member?.boardId === card.boardId && member.columnId === null;
    }) : [card.id];
    const members = Array.from(canvas.querySelectorAll<HTMLElement>('[data-card-id]'))
      .filter(node => group.includes(node.dataset.cardId!))
      .map(node => ({
        node, card: state.cards[node.dataset.cardId!], translate: node.style.translate,
        zIndex: node.style.zIndex, shadow: node.style.boxShadow, transition: node.style.transition,
        dragging: node.getAttribute('data-dragging'),
      }));
    // A nested card cannot rise above another column's stacking context on its own.
    const sourceColumn = card.columnId !== null ? element.closest<HTMLElement>('[data-column-id]') : null;
    const columnLayer = sourceColumn?.style.zIndex ?? '';
    const boardId = card.boardId;
    const viewport = state.boards[boardId].viewport;
    const bounds = canvas.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const origin = card.columnId === null ? { x: card.x, y: card.y }
      : screenToWorld(rect.left - bounds.left, rect.top - bounds.top, viewport);
    const start = { x: event.clientX, y: event.clientY };
    const grab = { x: (start.x - rect.left) / viewport.zoom, y: (start.y - rect.top) / viewport.zoom };
    const pointer = event.pointerId;
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let started = false;
    let frame = 0;
    let latest = start;
    let altHeld = event.altKey;

    function preview(client: Point, bypassSnap = false) {
      const store = useWorkspaceStore.getState();
      const view = store.boards[boardId].viewport;
      const box = canvas!.getBoundingClientRect();
      const world = screenToWorld(client.x - box.left, client.y - box.top, view);
      const trash = document.querySelector('[data-trash-zone="true"]');
      const overTrash = isOverTrashZone(client.x, client.y, trash?.getBoundingClientRect());
      const unsorted = document.querySelector('[data-unsorted-panel="true"]');
      const overUnsorted = !overTrash && isOverTrashZone(client.x, client.y, unsorted?.getBoundingClientRect());
      const inside = client.x >= box.left && client.x <= box.right && client.y >= box.top && client.y <= box.bottom;
      const activeColumnDrop = inside && !overTrash && !overUnsorted && group.length === 1
        ? findColumnDropTarget(client.x, client.y, card.type, card.id, columnTargets(canvas!, store.cards)) : null;
      let ghostPos = { x: world.x - grab.x, y: world.y - grab.y };
      if (!overTrash && !overUnsorted && !activeColumnDrop && !bypassSnap) {
        ghostPos = snapToGrid(ghostPos);
      }
      return { draggingIds: group, activeColumnDrop, overTrash, overUnsorted, ghostPos, inside };
    }

    function valid() {
      const store = useWorkspaceStore.getState();
      return store.activeBoardId === boardId && members.every(member =>
        store.cards[member.card.id] === member.card && member.node.isConnected);
    }

    function draw() {
      frame = 0;
      if (!valid()) return finish();
      const box = canvas!.getBoundingClientRect();
      const trash = document.querySelector('[data-trash-zone="true"]');
      const overTrashNow = isOverTrashZone(latest.x, latest.y, trash?.getBoundingClientRect());
      const unsorted = document.querySelector('[data-unsorted-panel="true"]');
      const overUnsortedNow = !overTrashNow && isOverTrashZone(latest.x, latest.y, unsorted?.getBoundingClientRect());
      const pan = edgePanDelta(latest, box, overTrashNow || overUnsortedNow);
      if (pan.x !== 0 || pan.y !== 0) {
        const store = useWorkspaceStore.getState();
        const view = store.boards[boardId].viewport;
        store.setViewport(boardId, { ...view, x: view.x + pan.x, y: view.y + pan.y });
      }
      // Keep interactive cards under the pointer between grid lines. Drop still snaps unless Alt is held.
      const next = preview(latest, altHeld || card.type === 'todo' || card.type === 'table' || card.type === 'media');
      const translate = (next.ghostPos.x - origin.x) + 'px ' + (next.ghostPos.y - origin.y) + 'px';
      if (sourceColumn) sourceColumn.style.zIndex = '2147483645';
      for (const { node } of members) {
        node.dataset.dragging = 'true';
        node.style.transition = 'none';
        node.style.translate = translate;
        node.style.zIndex = '2147483646';
        node.style.boxShadow = 'var(--shadow-card-drag)';
      }
      setDragState(next);
      useWorkspaceStore.getState().bumpLayoutVersion();
      if (pan.x !== 0 || pan.y !== 0) frame = requestAnimationFrame(draw);
    }

    function finish() {
      listeners.abort();
      cancelAnimationFrame(frame);
      cancel.current = null;
      if (target instanceof Element && target.hasPointerCapture(pointer)) target.releasePointerCapture(pointer);
      if (!started) return;
      if (sourceColumn) sourceColumn.style.zIndex = columnLayer;
      for (const { node, translate, zIndex, shadow, transition, dragging } of members) {
        if (dragging === null) delete node.dataset.dragging;
        else node.dataset.dragging = dragging;
        Object.assign(node.style, { translate, zIndex, boxShadow: shadow, transition });
      }
      setDragState(idle);
      useWorkspaceStore.getState().bumpLayoutVersion();
    }

    function moved(client: Point) {
      return Math.hypot(client.x - start.x, client.y - start.y) >= 4;
    }

    function drop(e: PointerEvent) {
      if (e.pointerId !== pointer) return;
      const client = { x: e.clientX, y: e.clientY };
      if (!valid() || (!started && !moved(client))) return finish();
      const { ghostPos, activeColumnDrop, overTrash, overUnsorted } = preview(client, e.altKey);
      finish();
      // The release itself can cross the threshold before the first pointermove.
      const suppressClick = (clickEvent: MouseEvent) => { clickEvent.preventDefault(); clickEvent.stopPropagation(); };
      window.addEventListener('click', suppressClick, true);
      setTimeout(() => window.removeEventListener('click', suppressClick, true), 0);
      const store = useWorkspaceStore.getState();
      if (overTrash) {
        // A selected column already carries its children into the same trash entry.
        const roots = ids.filter(id => {
          const member = store.cards[id];
          return member?.boardId === boardId && (member.columnId === null || !ids.includes(member.columnId));
        });
        store.moveCardsToTrash(roots);
      } else if (overUnsorted) {
        for (const id of group) store.updateCard(id, { boardId: 'unsorted', columnId: null, order: 0 });
        store.clearSelection();
      } else if (activeColumnDrop) {
        const { columnId, insertIndex } = activeColumnDrop;
        if (columnId !== card.columnId || insertIndex !== card.order) store.moveCardToColumn(card.id, columnId, insertIndex);
      } else if (card.columnId !== null) store.detachCardFromColumn(card.id, ghostPos.x, ghostPos.y);
      else store.moveCards(members.map(({ card: member }) => ({
        id: member.id, x: member.x + ghostPos.x - origin.x, y: member.y + ghostPos.y - origin.y,
      })), true, true);
    }

    cancel.current = finish;
    event.stopPropagation();
    target.setPointerCapture(pointer);
    element.addEventListener('dragstart', e => e.preventDefault(), options);
    window.addEventListener('pointermove', e => {
      if (e.pointerId !== pointer) return;
      latest = { x: e.clientX, y: e.clientY };
      altHeld = e.altKey;
      if (!started && !moved(latest)) return;
      started = true;
      e.preventDefault();
      if (!frame) frame = requestAnimationFrame(draw);
    }, options);
    window.addEventListener('pointerup', drop, options);
    const cancelPointer = (e: PointerEvent) => { if (e.pointerId === pointer) finish(); };
    window.addEventListener('pointercancel', cancelPointer, options);
    element.addEventListener('lostpointercapture', cancelPointer, options);
    window.addEventListener('blur', finish, options);
    window.addEventListener('keydown', e => { if (e.key === 'Escape') finish(); }, options);
  }

  return { dragState, onDragStart };
}
