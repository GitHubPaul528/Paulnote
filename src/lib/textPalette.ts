const textBase = { default: '--text-primary', blue: '--text-heading-accent', muted: '--text-secondary', crimson: '--text-link' };
const highlightBase = { black: '--hl-black-bg', cyan: '--hl-cyan-bg', yellow: '--hl-yellow-bg' };
export type TextBase = keyof typeof textBase;
export type HighlightBase = keyof typeof highlightBase;

export function steps<T extends string>(base: T) {
  return [`${base}-1`, `${base}-2`, `${base}-3`, `${base}-4`] as const;
}

function withSteps<T extends string>(base: Record<T, string>) {
  type Key = T | ReturnType<typeof steps<T>>[number];
  const tokens = { ...base } as Record<Key, string>;
  for (const name of Object.keys(base) as T[]) {
    steps(name).forEach((key, i) => { tokens[key] = base[name] + '-' + (i + 1); });
  }
  return tokens;
}
export const textColors = withSteps(textBase);
export const highlights = withSteps(highlightBase);
export type TextColor = keyof typeof textColors;
export type Highlight = keyof typeof highlights;
