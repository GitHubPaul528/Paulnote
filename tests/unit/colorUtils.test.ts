import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ColorCard, colorCardFields } from '../../src/components/cards/ColorCard';
import { contrastInk, formatRgb, hexToRgb, normalizeHex } from '../../src/lib/colorUtils';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';
import type { ColorCard as ColorData } from '../../src/types/workspace';

describe('hex normalization', () => {
  it('accepts short, bare, and mixed-case hex and returns uppercase #RRGGBB', () => {
    expect(normalizeHex('#abc')).toBe('#AABBCC');
    expect(normalizeHex('ABC')).toBe('#AABBCC');
    expect(normalizeHex('aabbcc')).toBe('#AABBCC');
    expect(normalizeHex('#AABBCC')).toBe('#AABBCC');
    expect(normalizeHex('  #c5a87a  ')).toBe('#C5A87A');
  });

  it('rejects empty, shorthand-invalid, and non-hex input', () => {
    for (const input of ['', '#', '#ab', '#abcd', '#aabbccdd', 'gg0000', 'rgb(0, 0, 0)', '#xyzxyz', 'aa bb cc']) {
      expect(normalizeHex(input)).toBeNull();
    }
  });
});

describe('rgb conversion', () => {
  it('parses shorthand and full hex into channels', () => {
    expect(hexToRgb('#abc')).toEqual({ r: 170, g: 187, b: 204 });
    expect(hexToRgb('#C5A87A')).toEqual({ r: 197, g: 168, b: 122 });
    expect(hexToRgb('000')).toEqual({ r: 0, g: 0, b: 0 });
    expect(hexToRgb('#FFFFFF')).toEqual({ r: 255, g: 255, b: 255 });
    expect(hexToRgb('nope')).toBeNull();
  });

  it('formats the warm-sand example and hides invalid colors', () => {
    expect(formatRgb('#C5A87A')).toBe('rgb(197, 168, 122)');
    expect(formatRgb('abc')).toBe('rgb(170, 187, 204)');
    expect(formatRgb('red')).toBe('');
  });
});

describe('contrast ink', () => {
  it('uses light ink on black and dark ink on white', () => {
    expect(contrastInk('#000000')).toBe('light');
    expect(contrastInk('#000')).toBe('light');
    expect(contrastInk('#FFFFFF')).toBe('dark');
    expect(contrastInk('fff')).toBe('dark');
    expect(contrastInk('not-a-color')).toBe('dark');
  });

  it('separates pale, deep, and mid-tone swatches around the WCAG threshold', () => {
    expect(contrastInk('#E5E83A')).toBe('dark');
    expect(contrastInk('#C5A87A')).toBe('dark');
    expect(contrastInk('#F6E7C1')).toBe('dark');
    expect(contrastInk('#808080')).toBe('dark');
    expect(contrastInk('#767676')).toBe('dark');
    expect(contrastInk('#757575')).toBe('light');
    expect(contrastInk('#555555')).toBe('light');
    expect(contrastInk('#333333')).toBe('light');
    expect(contrastInk('#0A1628')).toBe('light');
    expect(contrastInk('#0B1F3A')).toBe('light');
  });
});

function swatch(hex: string, name: string): ColorData {
  return {
    id: 'swatch', boardId: 'home', columnId: null, order: 0, type: 'color',
    x: 0, y: 0, width: 220, zIndex: 1, hex, name, createdAt: 1, updatedAt: 1,
  };
}

function markup(hex: string, name: string) {
  return renderToStaticMarkup(createElement(ColorCard, { card: swatch(hex, name) }));
}

describe('color card presentation', () => {
  it('renders a pantone swatch with copy, picker, name, and rgb', () => {
    const html = markup('#C5A87A', '暖沙棕');
    expect(html).toContain('min-h-28');
    expect(html).toContain('#C5A87A');
    expect(html).toContain('rgb(197, 168, 122)');
    expect(html).toContain('暖沙棕');
    expect(html).toContain('复制色值');
    expect(html).toContain('>复制<');
    expect(html).toContain('aria-label="取色"');
    expect(html).toContain('type="color"');
    expect(html).toContain('var(--swatch-ink-dark)');
    expect(html).toContain('bg-[var(--bg-card)]');
    expect(html).not.toContain('aria-label="色名"');
    expect(html.match(/<input/g)).toHaveLength(1);
  });

  it('flips the hex ink for a deep swatch and shows a placeholder for a blank name', () => {
    const navy = markup('#0A1628', '深夜蓝');
    expect(navy).toContain('var(--swatch-ink-light)');
    expect(navy).not.toContain('var(--swatch-ink-dark)');
    expect(markup('#FFFFFF', '')).toContain('未命名颜色');
  });
});

describe('color card store updates', () => {
  let store: ReturnType<typeof createWorkspaceStore>;

  beforeEach(async () => {
    await replaceWorkspace(createSeed(), []);
    store = createWorkspaceStore();
    await store.getState().hydrateFromIDB();
  });

  afterEach(async () => {
    await store.getState().exportBackupJSON();
  });

  it('persists a normalized swatch and ignores invalid hex writes', async () => {
    const id = store.getState().createCard('color', {});
    expect(store.getState().cards[id]).toMatchObject({ type: 'color', hex: '#436FCE', name: '海湾蓝' });

    const next = colorCardFields('aabbcc', '  雾蓝  ');
    expect(next).toEqual({ hex: '#AABBCC', name: '雾蓝' });
    store.getState().updateCard(id, next!);
    expect(store.getState().cards[id]).toMatchObject({ hex: '#AABBCC', name: '雾蓝' });
    expect(formatRgb('#AABBCC')).toBe('rgb(170, 187, 204)');

    expect(colorCardFields('#abc', '  薄雾  ')).toEqual({ hex: '#AABBCC', name: '薄雾' });
    expect(colorCardFields('nope', '坏色')).toBeNull();
    store.getState().updateCard(id, { hex: 'red' });
    expect(store.getState().cards[id]).toMatchObject({ hex: '#AABBCC', name: '雾蓝' });

    store.getState().updateCard(id, { name: '' });
    expect(store.getState().cards[id]).toMatchObject({ name: '' });
    store.getState().undo();
    expect(store.getState().cards[id]).toMatchObject({ hex: '#AABBCC', name: '雾蓝' });

    const saved = JSON.parse(await store.getState().exportBackupJSON());
    expect(saved.snapshot.cards[id]).toMatchObject({ type: 'color', hex: '#AABBCC', name: '雾蓝' });
    const reopened = createWorkspaceStore();
    await reopened.getState().hydrateFromIDB();
    expect(reopened.getState().cards[id]).toMatchObject({ type: 'color', hex: '#AABBCC', name: '雾蓝' });
  });
});
