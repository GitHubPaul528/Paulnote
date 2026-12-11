import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import type { Point } from '../../lib/geometry';

export function ToolDragGhost({ point, children }: { point: Point; children: ReactNode }) {
  return createPortal(<div aria-hidden="true"
    className="pointer-events-none fixed left-0 top-0 z-50 flex items-center gap-2 rounded-(--radius-control) border border-(--border-card) bg-(--bg-card) px-3 py-2 text-xs shadow-(--shadow-card-drag)"
    style={{ transform: `translate3d(${point.x + 12}px, ${point.y + 12}px, 0)` }}>{children}</div>, document.body);
}
