import type { Rect } from './geometry';

// Subtract the union of card faces from one clip path. Overlapping cards must
// stay opaque, and the invisible stroke hit area must follow the same clip.
export function lineClipPath(bounds: Rect, faces: Rect[]): string {
  const events: { y: number; face: Rect; enter: boolean }[] = [];
  const right = bounds.x + bounds.width;
  const bottom = bounds.y + bounds.height;
  for (const face of faces) {
    if (face.x >= right || face.x + face.width <= bounds.x) continue;
    const top = Math.max(face.y, bounds.y);
    const end = Math.min(face.y + face.height, bottom);
    if (end <= top) continue;
    events.push({ y: top, face, enter: true }, { y: end, face, enter: false });
  }
  events.sort((a, b) => a.y - b.y);
  const active = new Set<Rect>();
  let y = bounds.y;
  let path = '';
  function strip(end: number) {
    if (end <= y) return;
    let x = bounds.x;
    for (const face of [...active].sort((a, b) => a.x - b.x)) {
      if (face.x > x) path += `M${x} ${y}H${face.x}V${end}H${x}Z`;
      x = Math.max(x, face.x + face.width);
    }
    if (x < right) path += `M${x} ${y}H${right}V${end}H${x}Z`;
    y = end;
  }
  for (const event of events) {
    strip(event.y);
    if (event.enter) active.add(event.face);
    else active.delete(event.face);
  }
  strip(bottom);
  return path;
}
