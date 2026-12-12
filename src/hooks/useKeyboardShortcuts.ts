import { createContext, useContext, useEffect, useState } from 'react';
import { copyCardsToClipboard, hasCopiedCards, osClipboardHasPayload, pasteCardsToBoard } from '../lib/cardClipboard';
import { canCopyCard } from '../lib/cardCopies';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { Card } from '../types/workspace';

export const FitToContentContext = createContext<(() => void) | undefined>(undefined);

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || !('closest' in target) || typeof target.closest !== 'function') return false;
  if (target.closest('input, textarea, select, [role="textbox"]')) return true;
  const editor = target.closest('[contenteditable]');
  return Boolean(editor && editor.getAttribute('contenteditable') !== 'false');
}

function selectedText() {
  const value = globalThis.getSelection?.()?.toString?.();
  return typeof value === 'string' ? value : '';
}

type ShortcutEvent = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing' | 'target'>;
export function workspaceShortcut(event: ShortcutEvent) {
  if (event.isComposing || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === 'escape') return 'clear';
  const insideCard = Boolean(event.target && 'closest' in event.target && typeof event.target.closest === 'function'
    && event.target.closest('[data-card-id]'));
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && key === 'd' && (!isTypingTarget(event.target) || insideCard)) {
    return 'duplicate';
  }
  if (isTypingTarget(event.target)) return;
  if (event.metaKey || event.ctrlKey) {
    if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
    if (key === 'y' && event.ctrlKey) return 'redo';
    if (key === 'k') return 'search';
    if (key === 'a' && !event.shiftKey) return 'selectAll';
    if (key === 'c' && !event.shiftKey) return selectedText() ? undefined : 'copy';
    if (key === 'v' && !event.shiftKey && hasCopiedCards()) return 'paste';
    return;
  }
  if (!event.shiftKey && (key === 'enter' || key === 'f2')) return 'activate';
  if (event.shiftKey && (event.code === 'Digit1' || key === '1' || key === '!')) return 'fit';
  if (key === 'delete' || key === 'backspace') return 'delete';
  if (event.code === 'Space' || key === ' ') return 'pan';
}

export function deleteSelection() {
  const state = useWorkspaceStore.getState();
  if (state.selectedLineId) state.deleteLine(state.selectedLineId);
  else if (state.selectedCardIds.length) state.moveCardsToTrash(state.selectedCardIds);
}

export function useKeyboardShortcuts(onOpenSearch: () => void) {
  const [spaceHeld, setSpaceHeld] = useState(false);
  const onFitToContent = useContext(FitToContentContext);
  useEffect(() => {
    function down(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      const action = workspaceShortcut(event);
      if (!action || (action === 'fit' && !onFitToContent) || action === 'paste') return;
      if ((action === 'selectAll' || action === 'duplicate') && document.querySelector('dialog[open]')) return;
      if (action === 'activate') {
        if (event.repeat || event.keyCode === 229 || document.querySelector('dialog[open], [role="dialog"], [role="menu"]')) return;
        if (event.target instanceof Element && event.target.closest('button,a,[role="button"],[data-canvas-overlay],audio,video,[tabindex="0"]')) return;
        const { selectedCardIds } = useWorkspaceStore.getState();
        if (selectedCardIds.length !== 1) return;
        const root = document.querySelector<HTMLElement>('[data-card-id="' + CSS.escape(selectedCardIds[0]) + '"]');
        const target = root?.matches('[data-card-primary]') ? root : root?.querySelector<HTMLElement>('[data-card-primary]');
        if (!target || target.closest('[data-card-id]') !== root) return;
        event.preventDefault();
        if (target instanceof HTMLButtonElement) target.click();
        else if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
          target.focus({ preventScroll: true });
          target.select();
        } else target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
        return;
      }
      if (action === 'pan' && event.target instanceof Element &&
          event.target.closest('button, a[href], [role="button"]')) return;
      event.preventDefault();
      const state = useWorkspaceStore.getState();
      switch (action) {
        case 'undo': state.undo(); break;
        case 'redo': state.redo(); break;
        case 'clear': state.clearSelection(); globalThis.getSelection?.()?.removeAllRanges(); setSpaceHeld(false); break;
        case 'delete': deleteSelection(); break;
        case 'search': if (!event.repeat) onOpenSearch(); break;
        case 'selectAll': {
          if (event.repeat) break;
          const ids = Object.values(state.cards)
            .filter(card => card.boardId === state.activeBoardId && card.columnId === null)
            .map(card => card.id);
          state.selectCards(ids);
          break;
        }
        case 'duplicate': {
          if (event.repeat) break;
          const focusedCardId = event.target instanceof Element
            ? event.target.closest<HTMLElement>('[data-card-id]')?.dataset.cardId : undefined;
          const ids = isTypingTarget(event.target) && focusedCardId && !state.selectedCardIds.includes(focusedCardId)
            ? [focusedCardId]
            : state.selectedCardIds.length
              ? state.selectedCardIds
              : focusedCardId ? [focusedCardId] : [];
          if (ids.length) {
            if (isTypingTarget(event.target) && event.target instanceof HTMLElement) event.target.blur();
            state.duplicateCards(ids);
          }
          break;
        }
        case 'copy': {
          if (event.repeat) break;
          const selected = state.selectedCardIds.map(id => state.cards[id]).filter((card): card is Card => Boolean(card));
          if (selected.some(canCopyCard)) copyCardsToClipboard(selected);
          break;
        }
        case 'fit': if (!event.repeat) onFitToContent?.(); break;
        case 'pan': setSpaceHeld(true); break;
      }
    }
    function paste(event: ClipboardEvent) {
      const data = event.clipboardData;
      if (!data || event.defaultPrevented || isTypingTarget(event.target) || isTypingTarget(document.activeElement)) return;
      if (event.target instanceof Element && event.target.closest('dialog')) return;
      const fileTypes = [...data.files].map(file => file.type);
      for (const item of data.items) if (item.kind === 'file') fileTypes.push(item.type);
      const text = data.getData('text/plain') || data.getData('text/uri-list');
      if (!hasCopiedCards() || osClipboardHasPayload(fileTypes, text)) return;
      event.preventDefault();
      pasteCardsToBoard(useWorkspaceStore.getState().activeBoardId);
    }
    function up(event: KeyboardEvent) {
      if (event.code === 'Space' || event.key === ' ') setSpaceHeld(false);
    }
    function reset() { setSpaceHeld(false); }
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', reset);
    document.addEventListener('paste', paste, true);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', reset);
      document.removeEventListener('paste', paste, true);
    };
  }, [onOpenSearch, onFitToContent]);
  return spaceHeld;
}
