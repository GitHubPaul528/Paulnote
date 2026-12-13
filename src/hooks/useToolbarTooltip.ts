import { useEffect } from 'react';

const hoverDelay = 200;

// One tooltip for the whole workspace, outside the canvas zoom transform.
export function useToolbarTooltip() {
  useEffect(() => {
    let target: HTMLElement | null = null;
    let timer: number | undefined;
    const tip = document.createElement('div');
    tip.setAttribute('role', 'tooltip');
    tip.className = 'pointer-events-none fixed z-[9999] max-w-[calc(100vw-1rem)] rounded-md border border-(--border-chrome) bg-(--bg-chrome) px-2 py-1 text-meta text-(--text-primary) shadow-(--shadow-popover)';

    function hide() {
      window.clearTimeout(timer);
      target = null;
      tip.remove();
    }

    function show() {
      if (!target?.isConnected || !target.matches(':hover')) return hide();
      const box = target.getBoundingClientRect();
      tip.textContent = target.dataset.tooltip ?? '';
      (target.closest('dialog[open]') ?? document.body).append(tip);
      const x = box.left + (box.width - tip.offsetWidth) / 2;
      const above = box.top - tip.offsetHeight - 6;
      tip.style.left = Math.max(8, Math.min(x, innerWidth - tip.offsetWidth - 8)) + 'px';
      tip.style.top = (above >= 8 ? above : box.bottom + 6) + 'px';
    }

    function enter(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || event.buttons || !(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLElement>('[data-tooltip]');
      if (!button || button === target) return;
      hide();
      target = button;
      timer = window.setTimeout(show, hoverDelay);
    }

    function leave(event: PointerEvent) {
      if (target && !(event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) hide();
    }

    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    document.addEventListener('pointerover', enter, options);
    document.addEventListener('pointerout', leave, options);
    for (const event of ['pointerdown', 'pointercancel', 'keydown', 'scroll', 'blur', 'resize']) {
      window.addEventListener(event, hide, options);
    }
    return () => { controller.abort(); hide(); };
  }, []);
}
