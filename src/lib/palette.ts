/** Preset IDs are stored in backups. Keep the order consistent across pickers. */
export const paperTints = ['slate', 'blush', 'sand', 'sage', 'teal', 'sky', 'plum', 'mauve'] as const;
export type PaperTint = typeof paperTints[number];
export const softTints = paperTints.map(tint => `${tint}-soft` as const);

export const accents = ['slate', 'rose', 'amber', 'sage', 'teal', 'blue', 'plum', 'mauve'] as const;
export type Accent = typeof accents[number];
export const accentNames: Record<Accent, string> = {
  slate: '岩灰', rose: '野玫瑰', amber: '琥珀橙', sage: '橄榄绿',
  teal: '松石青', blue: '海湾蓝', plum: '鸢尾紫', mauve: '兰花粉',
};

/** Fixed sRGB samples for color cards and exports without a live theme. */
export const samples: Record<Accent, string> = {
  slate: '#68758C', rose: '#CF5166', amber: '#BC721F', sage: '#588347',
  teal: '#10877E', blue: '#436FCE', plum: '#7960C4', mauve: '#AC519C',
};

export const defaultSample = { hex: samples.blue, name: accentNames.blue };

/** A stroke is artwork. Store its actual color, independent of future theme changes. */
const black = '#272E3D';
const blue = '#426FDB';
export const inks = [
  { label: '黑', value: black },
  { label: '红', value: '#DC4657' },
  { label: '橙', value: '#C67022' },
  { label: '绿', value: '#21875E' },
  { label: '蓝', value: blue },
  { label: '紫', value: '#8554C6' },
] as const;

export function initialInk() {
  return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
    ? blue : black;
}

export const annotationInks = [
  ...inks, { label: '黄', value: '#FFDA54' }, { label: '白', value: '#FFFFFF' },
] as const;

/** Toolbar and PNG export must use identical IDs, including legacy 'green'. */
export const connectorColors = [
  { id: 'slate', label: '默认深灰', token: '--text-secondary', fallback: '#57606A' },
  { id: 'rose', label: '玫红', token: '--icon-rose', fallback: samples.rose },
  { id: 'terracotta', label: '陶红', token: '--text-link', fallback: '#A53C29' },
  { id: 'amber', label: '暖橙', token: '--icon-amber', fallback: samples.amber },
  { id: 'green', label: '翠绿', token: '--icon-sage', fallback: samples.sage },
  { id: 'teal', label: '松石青', token: '--icon-teal', fallback: samples.teal },
  { id: 'blue', label: '海湾蓝', token: '--icon-blue', fallback: samples.blue },
  { id: 'plum', label: '鸢尾紫', token: '--icon-plum', fallback: samples.plum },
  { id: 'mauve', label: '兰花粉', token: '--icon-mauve', fallback: samples.mauve },
] as const;
