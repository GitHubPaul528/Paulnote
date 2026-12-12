// Popovers live outside the scaled canvas, so size and place them in screen pixels.
export function positionCardPopover(anchor: HTMLElement, panel: HTMLElement, align: 'start' | 'end' = 'end') {
  const margin = 8;
  const gap = 6;
  let frame = 0;
  function place() {
    const rect = anchor.getBoundingClientRect();
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const left = align === 'end' ? rect.right - width : rect.left;
    const available = window.innerHeight - rect.bottom;
    const top = available < height + gap + margin && rect.top > available
      ? rect.top - height - gap : rect.bottom + gap;
    panel.style.left = Math.max(margin, Math.min(left, window.innerWidth - width - margin)) + 'px';
    panel.style.top = Math.max(margin, Math.min(top, window.innerHeight - height - margin)) + 'px';
  }
  function reposition(event: Event) {
    if (event.target instanceof Node && panel.contains(event.target)) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(place);
  }
  place();
  const observer = new ResizeObserver(place);
  observer.observe(panel);
  observer.observe(anchor);
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition, true);
  window.addEventListener('wheel', reposition, { capture: true, passive: true });
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', reposition);
    window.removeEventListener('scroll', reposition, true);
    window.removeEventListener('wheel', reposition, true);
  };
}
