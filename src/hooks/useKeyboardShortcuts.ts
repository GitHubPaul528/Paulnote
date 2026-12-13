import { createContext, useContext, useEffect, useState } from 'react';
import {
  cardClipboardStampArmed, disarmCardClipboardStamp, getCopiedCards,
  hasCopiedCards, internalClipboardHtml, internalClipboardLabel, shouldPasteInternalCards,
} from '../lib/cardClipboard';
import {
  canvasPasteBlocked, clearSelectionCommand, copySelectionCommand, deleteSelectionCommand,
  duplicateCardsCommand, hasActiveTextSelection, isComposingEvent, isPlainPasteChord, isTypingTarget,
  pasteInternalCardsCommand, pastePlainTextCommand, redoCommand, selectAllCommand, undoCommand,
  type ShortcutEventLike,
} from '../lib/cardCommands';
import {
  armPlainTextPaste, plainTextPastePending, takePlainTextPaste,
} from '../lib/smartPaste';
import {
  consumeStylePasteHandled, copyStyleFromSelection, hasCopiedCardStyle, markStylePasteHandled, pasteStyleToSelection,
} from '../lib/styleClipboard';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

export { canvasPasteBlocked, isPlainPasteChord, isTypingTarget };

export function isStyleCopyChord(event: ShortcutEventLike): boolean {
  if (isComposingEvent(event) || event.altKey) return false;
  if (!(event.metaKey || event.ctrlKey) || !event.shiftKey) return false;
  return event.key.toLowerCase() === 'c';
}

export const FitToContentContext = createContext<(() => void) | undefined>(undefined);

type ShortcutEvent = ShortcutEventLike;

export function workspaceShortcut(event: ShortcutEvent) {
  if (isComposingEvent(event) || event.altKey) return;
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
    if (key === 'c' && !event.shiftKey) return hasActiveTextSelection() ? undefined : 'copy';
    if (key === 'v' && !event.shiftKey && hasCopiedCards()) return 'paste';
    return;
  }
  if (!event.shiftKey && (key === 'enter' || key === 'f2')) return 'activate';
  if (event.shiftKey && (event.code === 'Digit1' || key === '1' || key === '!')) return 'fit';
  if (key === 'delete' || key === 'backspace') return 'delete';
  if (event.code === 'Space' || key === ' ') return 'pan';
}

export function deleteSelection() {
  deleteSelectionCommand();
}

async function flushPlainTextPaste(originBoardId: string) {
  if (!takePlainTextPaste() || canvasPasteBlocked(document.activeElement)) return;
  await pastePlainTextCommand({ boardId: originBoardId });
}

export function useKeyboardShortcuts(onOpenSearch: () => void) {
  const [spaceHeld, setSpaceHeld] = useState(false);
  const onFitToContent = useContext(FitToContentContext);
  useEffect(() => {
    function down(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (isStyleCopyChord(event)) {
        if (event.repeat || canvasPasteBlocked(event.target) || hasActiveTextSelection()) return;
        const { selectedCardIds } = useWorkspaceStore.getState();
        if (!selectedCardIds.length) return;
        if (copyStyleFromSelection(selectedCardIds)) event.preventDefault();
        return;
      }
      if (isPlainPasteChord(event)) {
        if (event.repeat || canvasPasteBlocked(event.target)) return;
        const state = useWorkspaceStore.getState();
        if (state.selectedCardIds.length > 0 && hasCopiedCardStyle()) {
          event.preventDefault();
          markStylePasteHandled();
          pasteStyleToSelection(state.selectedCardIds);
          return;
        }
        const originBoardId = state.activeBoardId;
        armPlainTextPaste();
        window.setTimeout(() => { void flushPlainTextPaste(originBoardId); }, 0);
        return;
      }
      const action = workspaceShortcut(event);
      if (!action || (action === 'fit' && !onFitToContent) || action === 'paste') return;
      if ((action === 'selectAll' || action === 'duplicate') && document.querySelector('dialog[open]')) return;
      if (action === 'activate') {
        if (event.repeat || isComposingEvent(event) || document.querySelector('dialog[open], [role="dialog"], [role="menu"]')) return;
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
      if (action === 'copy') {
        if (event.repeat) return;
        copySelectionCommand(undefined, { armStamp: true });
        return;
      }
      event.preventDefault();
      const state = useWorkspaceStore.getState();
      switch (action) {
        case 'undo': undoCommand(); break;
        case 'redo': redoCommand(); break;
        case 'clear': clearSelectionCommand(); setSpaceHeld(false); break;
        case 'delete': deleteSelectionCommand(); break;
        case 'search': if (!event.repeat) onOpenSearch(); break;
        case 'selectAll':
          if (!event.repeat) selectAllCommand();
          break;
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
            duplicateCardsCommand(ids);
          }
          break;
        }
        case 'fit': if (!event.repeat) onFitToContent?.(); break;
        case 'pan': setSpaceHeld(true); break;
      }
    }
    function copy(event: ClipboardEvent) {
      if (!cardClipboardStampArmed()) return;
      if (isTypingTarget(event.target) || isTypingTarget(document.activeElement) || hasActiveTextSelection()) {
        disarmCardClipboardStamp();
        return;
      }
      if (!event.clipboardData) return;
      disarmCardClipboardStamp();
      const label = internalClipboardLabel(getCopiedCards());
      if (!label) return;
      event.preventDefault();
      event.clipboardData.setData('text/plain', label);
      event.clipboardData.setData('text/html', internalClipboardHtml(label));
    }
    function paste(event: ClipboardEvent) {
      if (consumeStylePasteHandled()) {
        event.preventDefault();
        return;
      }
      const data = event.clipboardData;
      if (!data || event.defaultPrevented || canvasPasteBlocked(event.target) || plainTextPastePending()) return;
      const fileTypes = [...data.files].map(file => file.type);
      for (const item of data.items) if (item.kind === 'file') fileTypes.push(item.type);
      const text = data.getData('text/plain') || data.getData('text/uri-list');
      if (!shouldPasteInternalCards(hasCopiedCards(), fileTypes, text, data.getData('text/html'))) return;
      event.preventDefault();
      pasteInternalCardsCommand();
    }
    function up(event: KeyboardEvent) {
      if (event.code === 'Space' || event.key === ' ') setSpaceHeld(false);
    }
    function reset() { setSpaceHeld(false); }
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', reset);
    document.addEventListener('copy', copy, true);
    document.addEventListener('paste', paste, true);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', reset);
      document.removeEventListener('copy', copy, true);
      document.removeEventListener('paste', paste, true);
    };
  }, [onOpenSearch, onFitToContent]);
  return spaceHeld;
}
