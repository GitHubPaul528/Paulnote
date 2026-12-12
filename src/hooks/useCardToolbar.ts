import { useLayoutEffect, useRef, useState } from 'react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

// The toolbar lives in world coordinates. Measure only visible controls and
// convert the screen-space correction back to world pixels.
export function useCardToolbar(shown: boolean, disabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const active = !disabled && (shown || hover || focus);
  const view = useWorkspaceStore(s => active && s.boards[s.activeBoardId]?.viewport);
  const layout = useWorkspaceStore(s => active && s.layoutVersion);
  useLayoutEffect(() => {
    const bar = ref.current;
    const card = bar?.closest<HTMLElement>('[data-card-id]');
    const canvas = card?.closest<HTMLElement>('[data-canvas-root]');
    if (!bar || !card || !canvas || !view) return;
    function fit(el: HTMLElement, parent: HTMLElement, root: HTMLElement, zoom: number) {
      const bounds = root.getBoundingClientRect();
      const box = parent.getBoundingClientRect();
      if (!el.offsetWidth || box.bottom < bounds.top || box.top > bounds.bottom ||
          box.right < bounds.left || box.left > bounds.right) {
        el.style.transform = '';
        return;
      }
      const scale = Math.min(1, Math.max(1, bounds.width - 12) / (el.offsetWidth * zoom));
      const width = el.offsetWidth * zoom * scale;
      const height = el.offsetHeight * zoom * scale;
      const right = box.right - parent.clientLeft * zoom;
      const bottom = box.top + parent.clientTop * zoom;
      const x = Math.max(bounds.left + 6 + width, Math.min(right, bounds.right - 6));
      const y = bottom - height >= bounds.top + 4 ? bottom
        : Math.min(bounds.bottom - 4, box.bottom + height);
      el.style.transformOrigin = 'bottom right';
      el.style.transform = 'translate(' + (x - right) / zoom + 'px,' + (y - bottom) / zoom + 'px) scale(' + scale + ')';
    }
    const place = () => fit(bar, card, canvas, view.zoom);
    place();
    const observer = new ResizeObserver(place);
    for (const el of [bar, card, canvas]) observer.observe(el);
    return () => { observer.disconnect(); bar.style.transform = ''; };
  }, [view, layout]);
  return { ref, events: {
    onPointerEnter: () => setHover(true), onPointerLeave: () => setHover(false),
    onFocusCapture: () => setFocus(true), onBlurCapture: () => setFocus(false),
  } };
}
