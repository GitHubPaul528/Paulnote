import type { Rect } from '../../lib/geometry';

export function SelectionBox({ bounds }: { bounds: Rect }) {
  return <div aria-hidden="true" className="pointer-events-none absolute border border-(--accent-primary) bg-(--accent-primary-soft)"
    style={{ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }} />;
}
