import type { SymbolViewProps } from 'expo-symbols';

type SFSymbol = Extract<SymbolViewProps['name'], string>;

/** Every icon the app uses, with the SF Symbol shown on iOS. Other platforms draw an SVG twin. */
export const SF_SYMBOLS = {
  arrowUp: 'arrow.up',
  stop: 'stop.fill',
  chevronDown: 'chevron.down',
  chevronRight: 'chevron.right',
  chevronLeft: 'chevron.left',
  xmark: 'xmark',
  checkmark: 'checkmark',
  compose: 'square.and.pencil',
  list: 'list.bullet',
  exclamationCircle: 'exclamationmark.circle',
  lightbulb: 'lightbulb',
  eye: 'eye',
  forward: 'forward.end',
  arrowRight: 'arrow.right',
  bubble: 'bubble.left',
  magnifyingglass: 'magnifyingglass',
  chart: 'chart.bar',
  grid: 'square.grid.3x3',
  books: 'books.vertical',
  wrench: 'wrench.and.screwdriver',
  brain: 'brain',
  retry: 'arrow.clockwise',
  trophy: 'trophy',
  link: 'link',
  copy: 'doc.on.doc',
  flip: 'arrow.up.arrow.down',
  reset: 'arrow.counterclockwise',
  board: 'checkerboard.rectangle',
} as const satisfies Record<string, SFSymbol>;

export type IconName = keyof typeof SF_SYMBOLS;
