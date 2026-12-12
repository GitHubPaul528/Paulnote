/** WCAG 2 relative luminance. Dark ink wins once a swatch is lighter than this. */
const DARK_INK_LUMINANCE = 0.179;

function channel(value: number) {
  const srgb = value / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/** Three or six hex digits, with or without a leading hash, become uppercase six-digit form. */
export function normalizeHex(input: string): string | null {
  const body = input.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{3}$/.test(body) && !/^[0-9a-fA-F]{6}$/.test(body)) return null;
  const full = body.length === 3 ? body.split('').map(digit => digit + digit).join('') : body;
  return '#' + full.toUpperCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const normalized = normalizeHex(hex);
  if (!normalized) return null;
  const value = Number.parseInt(normalized.slice(1), 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export function formatRgb(hex: string): string {
  const rgb = hexToRgb(hex);
  return rgb ? `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})` : '';
}

/** `light` ink is for dark swatches; `dark` ink is for pale ones. */
export function contrastInk(hex: string): 'light' | 'dark' {
  const rgb = hexToRgb(hex);
  if (!rgb) return 'dark';
  const luminance = 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
  return luminance > DARK_INK_LUMINANCE ? 'dark' : 'light';
}

/** Keep a custom pair's paper subtle, just like the theme's preset pairs. */
export function pairedPaper(accent: string, paper: string, strength = 0.18): `#${string}` {
  const rgb = hexToRgb(accent);
  const base = hexToRgb(paper);
  if (!rgb || !base) throw new Error('Expected two hex colors');
  const mix = (key: keyof typeof rgb) =>
    Math.round(rgb[key] * strength + base[key] * (1 - strength)).toString(16).padStart(2, '0');
  return `#${mix('r')}${mix('g')}${mix('b')}`;
}
