import type { ReactNode } from 'react';
import { field } from './CardFrame';

// Let CardFrame receive the initial press. Focus (double-click, Tab or
// adding an item) restores native text selection for just that field.
export const dragField = field + ' block pointer-events-none focus:pointer-events-auto focus:cursor-text focus:select-text';

export function DragFirstField({ children, className }: { children: ReactNode; className: string }) {
  return <div className={'select-none ' + className} title="双击编辑"
    onDoubleClick={event => {
      if (event.target !== event.currentTarget) return;
      event.stopPropagation();
      event.currentTarget.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')?.focus({ preventScroll: true });
    }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter' && !event.defaultPrevented && event.target instanceof HTMLInputElement && !event.target.closest('table')) {
        event.preventDefault();
        event.target.blur();
      }
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (event.target instanceof HTMLElement) event.target.blur();
    }}>
    {children}
  </div>;
}
