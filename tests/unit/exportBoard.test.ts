import { describe, expect, it } from 'vitest';
import { buildLinePath } from '../../src/lib/lineRouting';
import {
  EXPORT_LINE_DASH,
  exportBoardToMarkdown,
  exportCardChrome,
  exportColorSwatch,
  exportDocumentSummary,
  exportHeadingMetrics,
  exportLineArrowAngles,
  exportMediaBadge,
  resolveExportBoardFill,
  resolveExportLinePaint,
  scaleAnnotationStrokes,
} from '../../src/lib/exportBoard';
import type { Board, Card } from '../../src/types/workspace';

const board: Board = {
  id: 'home', title: 'Field notes', parentId: null, icon: 'book', iconColor: 'sage',
  viewport: { x: 150, y: 80, zoom: 0.5 }, createdAt: 0, updatedAt: 0,
};
const base = { boardId: board.id, columnId: null, x: 0, y: 0, width: 200, zIndex: 1, order: 0, createdAt: 0, updatedAt: 0 };
function markdown(cards: Card[]) {
  return exportBoardToMarkdown(board.id, {
    boards: { home: board, child: { ...board, id: 'child', parentId: 'home', title: 'Archive' } },
    cards: Object.fromEntries(cards.map(card => [card.id, card])), lines: {},
  }).trimEnd();
}

describe('board Markdown export', () => {
  it('exports an empty board as a single heading', () => {
    expect(markdown([])).toBe('# Field notes');
  });

  it('uses world reading order and includes collapsed column children in stored order', () => {
    expect(markdown([
      { ...base, id: 'bottom', y: 50, x: -200, type: 'note', html: 'Last' },
      { ...base, id: 'child2', columnId: 'column', order: 1, type: 'image', assetId: 'photo', caption: 'Dawn', naturalWidth: 96, naturalHeight: 64 },
      { ...base, id: 'right', type: 'note', x: 50, html: 'Right' },
      { ...base, id: 'column', type: 'column', title: 'Morning', collapsed: true },
      { ...base, id: 'child1', columnId: 'column', type: 'link', title: '', hostname: 'maps.test', url: 'https://maps.test/trail', faviconUrl: null },
      { ...base, id: 'drawer', boardId: 'unsorted', type: 'note', html: 'Hidden' },
    ])).toBe('# Field notes\n\n## Morning\n\n- [maps.test](https://maps.test/trail)\n\n![Dawn](image:photo)\n\nRight\n\nLast');
  });

  it('preserves note paragraphs, bold and explicit breaks and removes unsafe HTML', () => {
    expect(markdown([{ ...base, id: 'n', type: 'note',
      html: '<p>Record <strong>中文</strong><br>line 2</p><script>alert(1)</script><p><span data-color="blue">2 &lt; 3</span><img src="x" onerror="bad()"></p>',
    }])).toBe('# Field notes\n\nRecord **中文**  \nline 2\n\n2 &lt; 3');
  });

  it('preserves plain ampersands and encodes Unicode whitespace in image references', () => {
    expect(markdown([
      { ...base, id: 'note', type: 'note', html: 'Arts &amp; crafts' },
      { ...base, id: 'image', y: 1, type: 'image', caption: '草图', assetId: 'A　B', naturalWidth: 1, naturalHeight: 1 },
    ])).toBe('# Field notes\n\nArts & crafts\n\n![草图](image:A%E3%80%80B)');
  });

  it('exports optional todo headings, completion state and per-item bold', () => {
    expect(markdown([
      { ...base, id: 'todo', type: 'todo', title: 'Packing', items: [
        { id: '1', text: 'Notebook', done: true, bold: true }, { id: '2', text: 'Water', done: false }] },
      { ...base, id: 'plain', y: 1, type: 'todo', title: '', items: [{ id: '3', text: 'Visit', done: false }] },
    ])).toBe('# Field notes\n\n### Packing\n- [x] **Notebook**\n- [ ] Water\n\n- [ ] Visit');
  });

  it('exports a rectangular GFM table with escaped cells and intact link destinations', () => {
    expect(markdown([{ ...base, id: 'table', type: 'table', headers: ['Site|ID'], rows: [
      [{ text: 'A|B\nC' }, { text: '[map]', href: 'https://maps.test/a(b)|c' }], [{ text: 'D' }],
    ] }])).toBe('# Field notes\n\n| Site\\|ID |  |\n| --- | --- |\n| A\\|B<br>C | [\\[map\\]](https://maps.test/a%28b%29%7Cc) |\n| D |  |');
  });

  it('summarizes a child board without exporting its contents', () => {
    expect(markdown([
      { ...base, id: 'folder', type: 'board', targetBoardId: 'child' },
      { ...base, id: 'nested', boardId: 'child', type: 'board', targetBoardId: 'grandchild' },
      { ...base, id: 'secret', boardId: 'child', type: 'note', html: 'Private note' },
    ])).toBe('# Field notes\n\n- 📁 **Archive** (1 board, 1 card)');
  });

  it('keeps editable link titles, escapes captions and leaves invalid URLs as text', () => {
    expect(markdown([
      { ...base, id: 'url', type: 'link', title: 'Atlas', url: 'maps.test', hostname: '', faviconUrl: null },
      { ...base, id: 'bad', y: 1, type: 'link', title: 'Draft', url: 'http://', hostname: '', faviconUrl: null },
      { ...base, id: 'img', y: 2, type: 'image', caption: 'Bird [2]', assetId: 'my photo', naturalHeight: 1, naturalWidth: 1 },
    ])).toBe('# Field notes\n\n- [Atlas](https://maps.test)\n\n- Draft\n\n![Bird \\[2\\]](image:my%20photo)');
  });

  it('exports phase 6 document, heading, color, media and sketch cards', () => {
    expect(markdown([
      { ...base, id: 'doc', type: 'document', title: 'Essay', body: 'One two 三', viewMode: 'card' },
      { ...base, id: 'untitled', y: 1, type: 'document', title: '', body: '', viewMode: 'icon' },
      { ...base, id: 'h1', y: 2, type: 'heading', text: 'North', level: 1, align: 'center' },
      { ...base, id: 'h3', y: 3, type: 'heading', text: 'Detail', level: 3, align: 'right' },
      { ...base, id: 'swatch', y: 4, type: 'color', hex: '#D96B7C', name: 'Rose' },
      { ...base, id: 'plain-swatch', y: 5, type: 'color', hex: '#112233', name: '' },
      { ...base, id: 'clip', y: 6, type: 'media', mediaKind: 'video', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Night' },
      { ...base, id: 'tape', y: 7, type: 'media', mediaKind: 'audio', url: '', title: 'Field recording' },
      { ...base, id: 'draw', y: 8, type: 'sketch', strokes: [], caption: 'Margin' },
      { ...base, id: 'blank-draw', y: 9, type: 'sketch', strokes: [], transparent: true },
    ])).toBe([
      '# Field notes',
      '### Essay\n\nOne two 三',
      '### 未命名文档',
      '## North',
      '#### Detail',
      '- 色卡：Rose `#D96B7C`',
      '- 色卡：`#112233`',
      '- [Night](https://www.youtube.com/watch?v=dQw4w9WgXcQ)',
      '- Field recording',
      '- 手绘草图：Margin',
      '- 手绘草图',
    ].join('\n\n'));
  });
});

const tokens: Record<string, string> = {
  'text-secondary': '#57606a',
  'accent-primary': '#2563eb',
  'text-link': '#d94b2b',
  'icon-sage': '#92b878',
  'icon-amber': '#d9a45b',
  'icon-rose': '#d96b7c',
  'icon-slate': '#9aa5b1',
};
const readToken = (name: string) => tokens[name] ?? '';

describe('PNG export paint helpers', () => {
  it('resolves line dash, arrows, stroke width and preset or hex color', () => {
    expect(resolveExportLinePaint({ endMarker: 'arrow' }, readToken)).toEqual({
      color: '#57606a', strokeWidth: 1.5, dashed: false, dash: [], startArrow: false, endArrow: true,
    });
    expect(resolveExportLinePaint({
      color: 'blue', strokeWidth: 4, dashed: true, startMarker: 'arrow', endMarker: 'none',
    }, readToken)).toEqual({
      color: '#2563eb', strokeWidth: 4, dashed: true, dash: [...EXPORT_LINE_DASH], startArrow: true, endArrow: false,
    });
    expect(EXPORT_LINE_DASH).toEqual([6, 4]);
    expect(resolveExportLinePaint({ color: '#D96B7C', strokeWidth: 2.5, endMarker: 'arrow' }, () => '').color).toBe('#d96b7c');
    expect(resolveExportLinePaint({ color: 'rose', strokeWidth: 9, endMarker: 'arrow' }, () => '')).toMatchObject({
      color: '#d96b7c', strokeWidth: 1.5,
    });
    expect(resolveExportLinePaint({ color: '#fff', endMarker: 'arrow' }, () => '').color).toBe('#57606a');
    expect(resolveExportLinePaint({ color: 'terracotta', endMarker: 'arrow' }, readToken).color).toBe('#d94b2b');
    expect(resolveExportLinePaint({ color: 'green', endMarker: 'arrow' }, () => '  #92b878  ').color).toBe('#92b878');
  });

  it('points the start arrow back along the path and keeps the end tangent', () => {
    const start = { x: 0, y: 0 };
    const end = { x: 80, y: 0 };
    const straight = exportLineArrowAngles(start, end, 'straight');
    expect(straight.end).toBeCloseTo(0);
    expect(straight.start).toBeCloseTo(Math.PI);
    const curved = exportLineArrowAngles(start, end, 'curved', 40);
    expect(curved.end).toBeCloseTo(buildLinePath(start, end, 'curved', 40).tangentAngle * Math.PI / 180);
    expect(curved.start).not.toBeCloseTo(curved.end);
  });

  it('resolves custom board hex and falls back when a preset token is missing', () => {
    expect(resolveExportBoardFill('sage', readToken)).toBe('#92b878');
    expect(resolveExportBoardFill('#D96B7C', readToken)).toBe('#d96b7c');
    expect(resolveExportBoardFill('#D96B7C', () => '')).toBe('#d96b7c');
    expect(resolveExportBoardFill('sage', () => '')).toBe('#92b878');
    expect(resolveExportBoardFill('nope', () => '')).toBe('#9aa5b1');
    expect(resolveExportBoardFill('#fff', readToken)).toBe('#9aa5b1');
  });

  it('scales image annotations into the exported image box', () => {
    const strokes = scaleAnnotationStrokes([
      { id: 'line', color: '#112233', width: 0.01, points: [{ x: 0, y: 0 }, { x: 1, y: 0.5 }] },
      { id: 'dot', color: 'red', width: 0.02, points: [{ x: 0.5, y: 1 }] },
      { id: 'empty', color: 'blue', width: 0.01, points: [] },
      { id: 'bad', color: 'blue', width: 0, points: [{ x: 0, y: 0 }] },
    ], 200, 100);
    expect(strokes).toEqual([
      {
        color: '#112233', lineWidth: 2, lineCap: 'round', lineJoin: 'round', dot: false, dotRadius: 0,
        points: [{ x: 0, y: 0 }, { x: 200, y: 50 }],
      },
      {
        color: 'red', lineWidth: 4, lineCap: 'round', lineJoin: 'round', dot: true, dotRadius: 2,
        points: [{ x: 100, y: 100 }],
      },
    ]);
    expect(scaleAnnotationStrokes([{ id: 'x', color: 'black', width: 0.01, points: [{ x: 0, y: 0 }] }], 0, 10)).toEqual([]);
  });

  it('describes phase 6 card chrome, headings, documents, swatches and media badges', () => {
    expect(exportCardChrome({ type: 'heading' }).framed).toBe(false);
    expect(exportCardChrome({ type: 'sketch', transparent: true }).framed).toBe(false);
    expect(exportCardChrome({ type: 'sketch' }).framed).toBe(true);
    expect(exportCardChrome({ type: 'note', transparent: true }).framed).toBe(true);
    expect(exportHeadingMetrics(1, 'left')).toMatchObject({ borderless: true, fontWeight: 700, fontSize: 28, align: 'left' });
    expect(exportHeadingMetrics(2, 'center').fontSize).toBe(22);
    expect(exportHeadingMetrics(3, 'right')).toMatchObject({ fontSize: 17, align: 'right', lineHeight: 17 * 1.2 });
    expect(exportDocumentSummary({ title: ' Essay ', body: 'One two 三', viewMode: 'icon' })).toEqual({
      viewMode: 'icon', title: 'Essay', words: 3, countLabel: '3 字',
    });
    expect(exportDocumentSummary({ title: '  ', body: '', viewMode: 'card' }).title).toBe('未命名文档');
    expect(exportColorSwatch({ hex: 'd96b7c', name: ' Rose ' })).toEqual({
      hex: '#D96B7C', name: 'Rose', rgb: 'rgb(217, 107, 124)', ink: 'dark',
    });
    expect(exportColorSwatch({ hex: '#EEF2F5', name: '' })).toMatchObject({ name: '未命名颜色', ink: 'dark', rgb: 'rgb(238, 242, 245)' });
    expect(exportColorSwatch({ hex: '#112233', name: 'Ink' }).ink).toBe('light');
    expect(exportMediaBadge({
      mediaKind: 'video', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: ' Night ',
    })).toEqual({ badge: 'YouTube', title: 'Night' });
    expect(exportMediaBadge({
      mediaKind: 'video', url: 'https://www.bilibili.com/video/BV1xx411c7mD', title: '',
    })).toEqual({ badge: '哔哩哔哩', title: '视频' });
    expect(exportMediaBadge({ mediaKind: 'audio', url: '', assetId: 'tape', title: 'Take' })).toEqual({
      badge: '本地音频', title: 'Take',
    });
    expect(exportMediaBadge({ mediaKind: 'audio', url: 'https://example.com/a.mp3', title: '' })).toEqual({
      badge: '音频直链', title: '音频',
    });
  });
});
