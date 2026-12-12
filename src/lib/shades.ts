export type Hex = `#${string}`;
export function isHex(value?: string): value is Hex {
  return !!value && /^#[0-9a-f]{6}$/i.test(value);
}

// Deliberately shift hue as well as lightness so roses include both coral and berry.
export const shades = {
  slate: ['#ABB7C7', '#8796AD', '#50617B', '#344157'],
  rose: ['#FA9994', '#F36A61', '#C53350', '#92264D'],
  amber: ['#F6BD6C', '#EA9038', '#BD591B', '#90401F'],
  sage: ['#A2C776', '#77AA55', '#36754D', '#21573E'],
  teal: ['#72D6CA', '#36B5A2', '#08746F', '#105461'],
  blue: ['#83BDFB', '#488FEC', '#3059B8', '#323F90'],
  plum: ['#BAA0F6', '#9C7BEB', '#7640BC', '#522D88'],
  mauve: ['#EF9CCB', '#D875BB', '#AC378D', '#7F316F'],
  black: ['#767F8E', '#465064', '#1A1D26', '#07080B'],
  yellow: ['#FFF4B8', '#FFE783', '#F8C832', '#DC9816'],
  white: ['#FFF9EE', '#F3F5FE', '#DBE4EF', '#BFC9D8'],
  terracotta: ['#F6AA87', '#ED775A', '#BE412D', '#852F29'],
} as const satisfies Record<string, readonly Hex[]>;

export const penShades = {
  黑: shades.black, 红: shades.rose, 橙: shades.amber, 绿: shades.sage, 蓝: shades.blue,
  紫: shades.plum, 黄: shades.yellow, 白: shades.white,
};
