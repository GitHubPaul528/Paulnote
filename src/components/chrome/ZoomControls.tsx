import { ChevronDown } from 'lucide-react';
import { canvasActions, zoomPresets, type CanvasRef } from '../../hooks/useCanvasViewport';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';

export function ZoomControls({ canvasRef }: { canvasRef: CanvasRef }) {
  const zoom = useWorkspaceStore(s => s.boards[s.activeBoardId]?.viewport.zoom ?? 1);
  const standard = zoomPresets.some(preset => preset === zoom);
  const actions = canvasActions(canvasRef);
  return <label className="relative mr-1 inline-flex shrink-0 items-center text-ui tabular-nums">
    <select aria-label="缩放" value={zoom}
      className="h-8 w-20 cursor-pointer appearance-none bg-(--bg-column-slot) font-medium rounded-(--radius-control) pl-2 pr-6 hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary)"
      onChange={event => {
        if (event.target.value === 'fit') actions.fitToContent();
        else actions.setZoom(Number(event.target.value));
      }}>
      {!standard && <option hidden value={zoom}>{Math.round(zoom * 100)}%</option>}
      {zoomPresets.map(value => <option key={value} value={value}>{value * 100}%</option>)}
      <option value="fit">适配画布</option>
    </select>
    <ChevronDown aria-hidden="true" size={12} className="pointer-events-none absolute right-2" />
  </label>;
}
