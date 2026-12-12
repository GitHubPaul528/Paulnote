import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LineItem } from '../../src/components/lines/LineItem';
import {
  LINE_COLOR_PRESETS,
  LINE_DASHARRAY,
  LINE_STROKE_WIDTHS,
  LINE_STYLE_DEFAULTS,
  LineToolbar,
  lineDasharray,
  resolveLineColor,
  resolveLineColorId,
  resolveLineMarkers,
  resolveLineStrokeWidth,
} from '../../src/components/lines/LineToolbar';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';

describe('line style helpers', () => {
  it('resolves omitted styles to the default ink, thin stroke, and end arrow', () => {
    expect(LINE_STYLE_DEFAULTS).toEqual({
      color: 'slate', startMarker: 'none', endMarker: 'arrow', dashed: false, strokeWidth: 1.5,
    });
    expect(LINE_COLOR_PRESETS.map(preset => preset.label)).toEqual(['默认深灰', '玫红', '陶红', '暖橙', '翠绿', '松石青', '海湾蓝', '鸢尾紫', '兰花粉']);
    expect(LINE_STROKE_WIDTHS.map(item => [item.label, item.width])).toEqual([['细', 1.5], ['中', 2.5], ['粗', 4]]);
    expect(resolveLineColorId(undefined)).toBe('slate');
    expect(resolveLineColor(undefined)).toBe('var(--text-secondary)');
    expect(resolveLineColor('not-a-token')).toBe('var(--text-secondary)');
    expect(resolveLineStrokeWidth(undefined)).toBe(1.5);
    expect(resolveLineStrokeWidth(9)).toBe(1.5);
    expect(lineDasharray(undefined)).toBeUndefined();
    expect(lineDasharray(false)).toBeUndefined();
    expect(lineDasharray(true)).toBe(LINE_DASHARRAY);
    expect(LINE_DASHARRAY).toBe('6 4');
    expect(resolveLineMarkers({ endMarker: 'arrow' }, 'm')).toEqual({ markerEnd: 'url(#m-slate)' });
    expect(resolveLineMarkers({ color: 'rose', startMarker: 'none', endMarker: 'none' }, 'm')).toEqual({});
  });

  it('keeps each arrowhead on the same preset color as the stroke', () => {
    for (const preset of LINE_COLOR_PRESETS) {
      expect(resolveLineColor(preset.id)).toBe(`var(${preset.token})`);
      expect(resolveLineMarkers({ color: preset.id, startMarker: 'arrow', endMarker: 'arrow' }, 'mk')).toEqual({
        markerStart: `url(#mk-${preset.id})`,
        markerEnd: `url(#mk-${preset.id})`,
      });
    }
    expect(resolveLineStrokeWidth(2.5)).toBe(2.5);
    expect(resolveLineStrokeWidth(4)).toBe(4);
  });
});

describe('rendered line style controls', () => {
  const line = {
    id: 'line', boardId: 'home', fromCardId: 'a', toCardId: 'b', style: 'straight' as const,
    startMarker: 'arrow' as const, endMarker: 'arrow' as const, color: 'terracotta', dashed: true, strokeWidth: 4,
    createdAt: 0, updatedAt: 0,
  };

  it('shows the preset colors, both arrows, dash, and stroke weights in Chinese', () => {
    const html = renderToStaticMarkup(createElement(LineToolbar, {
      line, midpoint: { x: 10, y: 20 }, offset: 0, zoom: 1, zIndex: 3,
    }));
    for (const label of [...LINE_COLOR_PRESETS.map(item => item.label), '起点箭头', '终点箭头', '虚线', '细', '中', '粗', '直线', '删除连线', '连线标签']) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    expect(html).toContain('aria-label="陶红" aria-pressed="true"');
    expect(html).toContain('aria-label="起点箭头" aria-pressed="true"');
    expect(html).toContain('aria-label="终点箭头" aria-pressed="true"');
    expect(html).toContain('aria-label="虚线" aria-pressed="true"');
    expect(html).toContain('aria-label="粗" aria-pressed="true"');
    expect(html).toContain('aria-label="细" aria-pressed="false"');
  });

  it('paints a bidirectional dashed stroke in the active preset color', () => {
    const html = renderToStaticMarkup(createElement('svg', null, createElement(LineItem, {
      line: { ...line, color: 'green', strokeWidth: 2.5 },
      path: { d: 'M0 0 L10 10', midpoint: { x: 5, y: 5 } },
      selected: true,
      markerId: 'm',
    })));
    expect(html).toContain('stroke="var(--icon-sage)"');
    expect(html).toContain('stroke-width="2.5"');
    expect(html).toContain('stroke-dasharray="6 4"');
    expect(html).toContain('marker-start="url(#m-green)"');
    expect(html).toContain('marker-end="url(#m-green)"');
  });
});

describe('updateLine style persistence', () => {
  let store: ReturnType<typeof createWorkspaceStore>;
  beforeEach(async () => {
    await replaceWorkspace(createSeed(), []);
    store = createWorkspaceStore();
    await store.getState().hydrateFromIDB();
  });
  afterEach(async () => {
    await store.getState().exportBackupJSON();
  });

  it('stores color, start marker, dash, and stroke width without dropping later edits', () => {
    const s = store.getState();
    const from = s.createCard('note', {});
    const to = s.createCard('note', { x: 280, y: 40 });
    const id = s.createLine(from, to)!;
    expect(store.getState().lines[id]).toMatchObject({ style: 'straight', endMarker: 'arrow' });
    expect(store.getState().lines[id]).not.toHaveProperty('color');
    expect(store.getState().lines[id]).not.toHaveProperty('startMarker');
    expect(store.getState().lines[id]).not.toHaveProperty('dashed');
    expect(store.getState().lines[id]).not.toHaveProperty('strokeWidth');

    s.updateLine(id, { color: 'blue', startMarker: 'arrow', dashed: true, strokeWidth: 2.5 });
    expect(store.getState().lines[id]).toMatchObject({
      color: 'blue', startMarker: 'arrow', endMarker: 'arrow', dashed: true, strokeWidth: 2.5,
    });

    s.updateLine(id, { color: 'rose', startMarker: 'none', dashed: false, strokeWidth: 4, style: 'curved', curveOffset: 12 });
    expect(store.getState().lines[id]).toMatchObject({
      color: 'rose', startMarker: 'none', endMarker: 'arrow', dashed: false, strokeWidth: 4, style: 'curved', curveOffset: 12,
    });
    expect(resolveLineMarkers(store.getState().lines[id], 'layer')).toEqual({ markerEnd: 'url(#layer-rose)' });
    expect(resolveLineColor(store.getState().lines[id].color)).toBe('var(--icon-rose)');
    expect(lineDasharray(store.getState().lines[id].dashed)).toBeUndefined();
    expect(resolveLineStrokeWidth(store.getState().lines[id].strokeWidth)).toBe(4);
  });
});
