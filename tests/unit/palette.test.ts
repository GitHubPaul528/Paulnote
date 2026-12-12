import { describe, expect, it } from 'vitest';
import { cardSchema } from '../../src/lib/backup';
import { resolveExportBoardFill, resolveExportLineColor } from '../../src/lib/exportBoard';
import { accents, connectorColors, samples } from '../../src/lib/palette';
const tints = ['slate', 'blush', 'sand', 'sage', 'teal', 'sky', 'plum', 'mauve'];

describe('workspace palette', () => {
  it('matches export fallbacks to fixed samples and respects active theme overrides', () => {
    for (const key of accents) {
      expect(resolveExportBoardFill(key, () => '')).toBe(samples[key].toLowerCase());
      expect(resolveExportBoardFill(key, token => token)).toBe('icon-' + key);
    }
    for (const entry of connectorColors) expect(resolveExportLineColor(entry.id, token => token)).toBe(entry.token.slice(2));
  });

  it('accepts existing and new paper colors without changing custom colors or historic strokes', () => {
    const base = { id: 'test', boardId: 'home', columnId: null, order: 0, x: 0, y: 0, width: 100,
      zIndex: 0, createdAt: 0, updatedAt: 0, topStripColor: '#AbC012', labels: [{ id: 'a', text: 'test', color: '#D96B7C' }] };
    for (const tint of ['default', '#123aBC', ...tints]) {
      const note = { ...base, type: 'note', html: 'test', tint };
      expect(cardSchema.parse(note)).toEqual(note);
    }
    for (const tint of ['#fff', '#12345G', 'url(x)']) {
      expect(cardSchema.safeParse({ ...base, type: 'note', html: 'test', tint }).success).toBe(false);
    }
    const sketch = { ...base, type: 'sketch', strokes: [{ id: 's', color: 'black', width: 0.01, points: [{ x: 0, y: 0 }] }] };
    expect(cardSchema.parse(sketch)).toEqual(sketch);
  });
});
