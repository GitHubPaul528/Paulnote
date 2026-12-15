import { ShadeButton } from '../cards/ShadeButton';
import { isHex, shades } from '../../lib/shades';
import { connectorColors } from '../../lib/palette';
import { useLayoutEffect, useRef, type ComponentType } from 'react';
import { ArrowLeft, ArrowRight, FlipVertical2, Minus, Plus, Spline, Trash2 } from 'lucide-react';
import type { Point } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { ConnectorLine, LineEndMarker } from '../../types/workspace';

export const LINE_COLOR_PRESETS = connectorColors;

export const LINE_STROKE_WIDTHS = [
  { id: 'thin', label: '细', width: 1.5 },
  { id: 'medium', label: '中', width: 2.5 },
  { id: 'thick', label: '粗', width: 4 },
] as const;

export const LINE_DASHARRAY = '6 4';

export const LINE_STYLE_DEFAULTS = {
  color: 'slate',
  startMarker: 'none',
  endMarker: 'arrow',
  dashed: false,
  strokeWidth: 1.5,
} as const satisfies {
  color: (typeof LINE_COLOR_PRESETS)[number]['id'];
  startMarker: LineEndMarker;
  endMarker: LineEndMarker;
  dashed: boolean;
  strokeWidth: (typeof LINE_STROKE_WIDTHS)[number]['width'];
};

export type LineColorId = (typeof LINE_COLOR_PRESETS)[number]['id'];

export function resolveLineColorId(color?: string): LineColorId {
  return LINE_COLOR_PRESETS.find(preset => preset.id === color)?.id ?? LINE_STYLE_DEFAULTS.color;
}

export function resolveLineColor(color?: string): string {
  if (isHex(color)) return color;
  const id = resolveLineColorId(color);
  const token = LINE_COLOR_PRESETS.find(preset => preset.id === id)!.token;
  return `var(${token})`;
}

export function resolveLineStrokeWidth(width?: number): number {
  return LINE_STROKE_WIDTHS.find(item => item.width === width)?.width ?? LINE_STYLE_DEFAULTS.strokeWidth;
}

export function lineDasharray(dashed?: boolean): string | undefined {
  return dashed ? LINE_DASHARRAY : undefined;
}

export function resolveLineMarkers(
  line: Pick<ConnectorLine, 'color' | 'startMarker' | 'endMarker'>,
  markerBaseId: string,
): { markerStart?: string; markerEnd?: string } {
  const id = isHex(line.color) ? line.color.slice(1) : resolveLineColorId(line.color);
  const href = `url(#${markerBaseId}-${id})`;
  return {
    ...(line.startMarker === 'arrow' ? { markerStart: href } : {}),
    ...(line.endMarker === 'arrow' ? { markerEnd: href } : {}),
  };
}

interface LineToolbarProps {
  line: ConnectorLine;
  midpoint: Point;
  start?: Point;
  end?: Point;
  offset: number;
  zoom: number;
  zIndex: number;
}

function Tool({ label, icon: Icon, onClick, pressed }: {
  label: string;
  icon: ComponentType<{ size?: number | string; 'aria-hidden'?: boolean | 'true' }>;
  onClick: () => void;
  pressed?: boolean;
}) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={pressed} onClick={onClick}
      className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-(--radius-control) hover:bg-(--bg-hover) aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary) focus-visible:outline-(--accent-primary)">
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}

function DashedIcon({ size = 16, ...rest }: { size?: number | string; 'aria-hidden'?: boolean | 'true' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" {...rest}>
      <path d="M2 8h12" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 2" />
    </svg>
  );
}

function Divider() {
  return <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-(--border-chrome)" />;
}

// Try the nearest positions around all three handles in screen pixels. Refit
// when the panel wraps, when curvature controls appear, or when the canvas pans.
function useToolbarPlacement(midpoint: Point, zoom: number, start?: Point, end?: Point) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = ref.current;
    const world = bar?.parentElement;
    const canvas = world?.closest<HTMLElement>('[data-canvas-root]');
    if (!bar || !world || !canvas || !start || !end) return;
    const place = () => {
      const root = canvas.getBoundingClientRect();
      const origin = world.getBoundingClientRect();
      const margin = 8, pad = 18;
      const width = bar.offsetWidth, height = bar.offsetHeight;
      const handles = [midpoint, start, end].map(p => ({
        x: origin.left + p.x * zoom, y: origin.top + p.y * zoom,
      }));
      const mid = handles[0];
      const xs = [mid.x - width / 2, ...handles.flatMap(p => [p.x - width - pad, p.x + pad])];
      const ys = handles.flatMap(p => [p.y - height - pad, p.y + pad]);
      let score = Infinity;
      for (const x of xs) for (const y of ys) {
        const left = Math.max(root.left + margin, Math.min(x, root.right - width - margin));
        const top = Math.max(root.top + margin, Math.min(y, root.bottom - height - margin));
        const blocked = handles.filter(p => p.x > left - pad && p.x < left + width + pad &&
          p.y > top - pad && p.y < top + height + pad).length;
        const cost = blocked * 1e6 + Math.hypot(left + width / 2 - mid.x, top + height / 2 - mid.y);
        if (cost >= score) continue;
        score = cost;
        bar.style.left = (left - origin.left) / zoom + 'px';
        bar.style.top = (top - origin.top) / zoom + 'px';
      }
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(canvas);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [midpoint, zoom, start, end]);
  return ref;
}

export function LineToolbar({ line, midpoint, start, end, offset, zoom, zIndex }: LineToolbarProps) {
  const ref = useToolbarPlacement(midpoint, zoom, start, end);
  const updateLine = useWorkspaceStore(state => state.updateLine);
  const deleteLine = useWorkspaceStore(state => state.deleteLine);
  const curved = line.style === 'curved';
  const colorId = isHex(line.color) ? undefined : resolveLineColorId(line.color);
  const strokeWidth = resolveLineStrokeWidth(line.strokeWidth);
  return (
    <div ref={ref} data-canvas-overlay role="group" aria-label="连线"
      className="tool-popover absolute flex w-max max-w-[calc(100%_-_1rem)] flex-col gap-1 p-1.5 text-(--text-secondary)"
      style={{ zIndex, transform: `scale(${1 / zoom})`, transformOrigin: 'top left' }}
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-0.5">
        <div role="group" aria-label="配色" className="flex w-full items-center justify-between border-b border-(--border-chrome) pb-1 min-[520px]:w-auto min-[520px]:border-0 min-[520px]:pb-0">
          {LINE_COLOR_PRESETS.map(preset => (
            <ShadeButton key={preset.id} tones={shades[preset.id === 'green' ? 'sage' : preset.id]}
              selected={line.color} onShade={color => updateLine(line.id, { color })} type="button" title={preset.label} aria-label={preset.label}
              aria-pressed={colorId === preset.id}
              onClick={() => updateLine(line.id, { color: preset.id })}
              className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-(--radius-control) hover:bg-(--bg-hover) aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-(--accent-primary) focus-visible:outline-(--accent-primary)">
              <span aria-hidden="true" className="size-3.5 rounded-full border border-(--border-card-hover)"
                style={{ backgroundColor: `var(${preset.token})` }} />
            </ShadeButton>
          ))}
        </div>
        <span className="hidden min-[520px]:contents"><Divider /></span>
        <Tool label="起点箭头" icon={ArrowLeft} pressed={line.startMarker === 'arrow'}
          onClick={() => updateLine(line.id, { startMarker: line.startMarker === 'arrow' ? 'none' : 'arrow' })} />
        <Tool label="终点箭头" icon={ArrowRight} pressed={line.endMarker === 'arrow'}
          onClick={() => updateLine(line.id, { endMarker: line.endMarker === 'arrow' ? 'none' : 'arrow' })} />
        <Tool label="虚线" icon={DashedIcon} pressed={line.dashed === true}
          onClick={() => updateLine(line.id, { dashed: line.dashed !== true })} />
        <Divider />
        <div role="group" aria-label="粗细" className="flex items-center">
          {LINE_STROKE_WIDTHS.map(item => (
            <button key={item.id} type="button" title={item.label} aria-label={item.label}
              aria-pressed={strokeWidth === item.width}
              onClick={() => updateLine(line.id, { strokeWidth: item.width })}
              className="h-7 shrink-0 cursor-pointer rounded-(--radius-control) px-1.5 text-ui hover:bg-(--bg-hover) aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary) focus-visible:outline-(--accent-primary)">
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-0.5">
        <Tool label={curved ? '曲线' : '直线'} icon={Spline} pressed={curved}
          onClick={() => updateLine(line.id, curved ? { style: 'straight' } :
            { style: 'curved', curveOffset: line.curveOffset || undefined })} />
        {curved && <>
          <Tool label="翻转弧度" icon={FlipVertical2}
            onClick={() => updateLine(line.id, { curveOffset: offset === 0 ? -16 : -offset })} />
          <Tool label="减小弧度" icon={Minus}
            onClick={() => updateLine(line.id, { curveOffset: Math.sign(offset) * Math.max(0, Math.abs(offset) - 16) })} />
          <Tool label="增大弧度" icon={Plus}
            onClick={() => updateLine(line.id, { curveOffset: offset + (offset < 0 ? -16 : 16) })} />
        </>}
        <input aria-label="连线标签" placeholder="添加标签" value={line.label ?? ''}
          className="min-w-0 w-24 rounded-(--radius-control) border border-(--border-card) px-1.5 py-1 text-ui text-(--text-primary) focus-visible:outline-(--accent-primary)"
          onChange={event => updateLine(line.id, { label: event.target.value })}
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); }} />
        <Tool label="删除连线" icon={Trash2} onClick={() => deleteLine(line.id)} />
      </div>
    </div>
  );
}
