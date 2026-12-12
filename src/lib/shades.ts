export type Hex = `#${string}`;
export function isHex(value?: string): value is Hex {
  return !!value && /^#[0-9a-f]{6}$/i.test(value);
}

// Deliberately shift hue as well as lightness so roses include both coral and berry.
export const shades = {
  slate: ['#ABB7C7', '#98A8BB', '#8796AD', '#677C97', '#50617B', '#40526B', '#344157', '#232D40'],
  rose: ['#FA9994', '#F98582', '#F36A61', '#E84954', '#C53350', '#AD2B50', '#92264D', '#711E42'],
  amber: ['#F6BD6C', '#FBA749', '#EA9038', '#D87526', '#BD591B', '#A44A22', '#90401F', '#6E321E'],
  sage: ['#A2C776', '#8ABA61', '#77AA55', '#548E4D', '#36754D', '#296545', '#21573E', '#163E32'],
  teal: ['#72D6CA', '#4EC9B4', '#36B5A2', '#12948D', '#08746F', '#0A666B', '#105461', '#0D3B4B'],
  blue: ['#83BDFB', '#66A9FA', '#488FEC', '#3473D6', '#3059B8', '#2B4CA5', '#323F90', '#252B68'],
  plum: ['#BAA0F6', '#AB88EE', '#9C7BEB', '#885BCD', '#7640BC', '#6635A1', '#522D88', '#392364'],
  mauve: ['#EF9CCB', '#E986C2', '#D875BB', '#C854A9', '#AC378D', '#952F7F', '#7F316F', '#612354'],
  black: ['#767F8E', '#5E687C', '#465064', '#323A4B', '#1A1D26', '#131623', '#07080B', '#000000'],
  yellow: ['#FFF4B8', '#FFEE99', '#FFE783', '#FFDA45', '#F8C832', '#F0AE1D', '#DC9816', '#B87510'],
  white: ['#FFF9EE', '#FCF8FC', '#F3F5FE', '#E6EDFB', '#DBE4EF', '#CDD7E6', '#BFC9D8', '#A8B8CF'],
  terracotta: ['#F6AA87', '#FA916F', '#ED775A', '#D85838', '#BE412D', '#9F362A', '#852F29', '#69252A'],
} as const satisfies Record<string, readonly [Hex, Hex, Hex, Hex, Hex, Hex, Hex, Hex]>;

export const penShades = {
  黑: shades.black, 红: shades.rose, 橙: shades.amber, 绿: shades.sage, 蓝: shades.blue,
  紫: shades.plum, 黄: shades.yellow, 白: shades.white,
};
