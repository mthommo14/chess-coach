// Colour tokens from T3 Code's mobile app (generated-uniwind-themes.css, default light and
// dark variants), keeping T3's names. Values are unchanged. See docs/t3-port-notes.md.
// The board colours at the end are our own.

export interface ThemeColors {
  readonly screen: string;
  readonly card: string;
  readonly cardAlt: string;
  readonly groupedCard: string;
  readonly foreground: string;
  readonly foregroundSecondary: string;
  readonly foregroundMuted: string;
  readonly border: string;
  readonly borderSubtle: string;
  readonly separator: string;
  readonly subtle: string;
  readonly subtleStrong: string;
  readonly focus: string;
  readonly primary: string;
  readonly primaryForeground: string;
  readonly primaryText: string;
  readonly secondary: string;
  readonly secondaryForeground: string;
  readonly prominentAction: string;
  readonly prominentActionForeground: string;
  readonly warning: string;
  readonly warningBorder: string;
  readonly warningForeground: string;
  readonly danger: string;
  readonly dangerBorder: string;
  readonly dangerForeground: string;
  readonly success: string;
  readonly successForeground: string;
  readonly input: string;
  readonly inputBorder: string;
  readonly placeholder: string;
  readonly icon: string;
  readonly iconMuted: string;
  readonly iconSubtle: string;
  readonly header: string;
  readonly headerForeground: string;
  readonly headerBorder: string;
  readonly glassSurface: string;
  readonly glassFallback: string;
  readonly composerSurface: string;
  readonly composerBorder: string;
  readonly mdBody: string;
  readonly mdStrong: string;
  readonly mdLink: string;
  readonly mdBlockquoteBorder: string;
  readonly mdBlockquoteBg: string;
  readonly mdCodeBg: string;
  readonly mdCodeText: string;
  readonly mdInlineCodeText: string;
  readonly mdHr: string;
  readonly userBubble: string;
  readonly userBubbleForeground: string;
  readonly userBubbleForegroundMuted: string;
  readonly backdrop: string;
  readonly shadow: string;
  /** Composer and floating control shadow (T3 `adaptive-black-a15-a35`). */
  readonly composerShadowOpacity: number;
  readonly boardLight: string;
  readonly boardDark: string;
  readonly boardLastMove: string;
  readonly boardSelected: string;
  readonly boardMoveDot: string;
  readonly boardCheck: string;
  readonly boardHint: string;
  readonly boardCoordOnLight: string;
  readonly boardCoordOnDark: string;
  /** T3's segmented control: the prominent action at 7% (light) or 10% (dark) over the screen. */
  readonly segmentTrack: string;
  /** T3's selected segment: secondary in light, the prominent action at 32% over the screen in dark. */
  readonly segmentSelected: string;
  readonly boardArrowGood: string;
  readonly boardArrowBad: string;
  readonly boardArrowNeutral: string;
  readonly boardHighlight: string;
}

export const lightColors: ThemeColors = {
  screen: '#fcfcfc',
  card: '#ffffff',
  cardAlt: '#fcfcfc',
  groupedCard: '#f4f4f5',
  foreground: '#27272a',
  foregroundSecondary: '#6f6f79',
  foregroundMuted: '#6f6f79',
  border: '#e4e4e7',
  borderSubtle: 'rgba(228, 228, 231, 0.7)',
  separator: 'rgba(228, 228, 231, 0.55)',
  subtle: '#fafafa',
  subtleStrong: '#fafafa',
  focus: '#1b4ed8',
  primary: '#1b4ed8',
  primaryForeground: '#ffffff',
  primaryText: '#1b4ed8',
  secondary: '#fafafa',
  secondaryForeground: '#27272a',
  prominentAction: '#27272a',
  prominentActionForeground: '#fcfcfc',
  warning: '#fcf4e8',
  warningBorder: 'rgba(254, 154, 0, 0.32)',
  warningForeground: '#bb4d00',
  danger: '#fcebec',
  dangerBorder: 'rgba(251, 44, 54, 0.32)',
  dangerForeground: '#c10007',
  // T3 `adaptive-emerald-*` tones, as hex.
  success: 'rgba(0, 188, 125, 0.12)',
  successForeground: '#007a55',
  input: '#ffffff',
  inputBorder: '#d4d4d8',
  placeholder: '#6f6f79',
  icon: '#27272a',
  iconMuted: '#71717b',
  iconSubtle: '#71717b',
  header: 'rgba(252, 252, 252, 0.97)',
  headerForeground: '#27272a',
  headerBorder: '#e4e4e7',
  glassSurface: 'rgba(255, 255, 255, 0.74)',
  // Without liquid glass (older iOS, the web) the floating surfaces are opaque: T3's 94% and 90%
  // let the reply's text show through the composer and the scroll-to-end button.
  glassFallback: 'rgb(244, 244, 245)',
  composerSurface: 'rgb(244, 244, 245)',
  composerBorder: 'rgba(228, 228, 231, 0.8)',
  mdBody: '#27272a',
  mdStrong: '#27272a',
  mdLink: '#1b4ed8',
  mdBlockquoteBorder: '#e4e4e7',
  mdBlockquoteBg: '#fafafa',
  mdCodeBg: '#ffffff',
  mdCodeText: '#27272a',
  mdInlineCodeText: '#6f6f79',
  mdHr: '#e4e4e7',
  userBubble: '#efeff1',
  userBubbleForeground: '#27272a',
  userBubbleForegroundMuted: 'rgba(39, 39, 42, 0.78)',
  backdrop: 'rgba(0, 0, 0, 0.22)',
  shadow: '#000000',
  composerShadowOpacity: 0.15,
  boardLight: '#ebecd0',
  boardDark: '#7d945d',
  boardLastMove: 'rgba(255, 214, 10, 0.42)',
  boardSelected: 'rgba(27, 78, 216, 0.32)',
  boardMoveDot: 'rgba(20, 20, 20, 0.22)',
  boardCheck: 'rgba(225, 29, 72, 0.75)',
  boardHint: 'rgba(27, 78, 216, 0.5)',
  boardCoordOnLight: '#7d945d',
  boardCoordOnDark: '#ebecd0',
  segmentTrack: '#ededed',
  segmentSelected: '#fafafa',
  // Lichess's arrow brushes (green, red, blue) at its 0.8 opacity.
  boardArrowGood: 'rgba(21, 120, 27, 0.8)',
  boardArrowBad: 'rgba(136, 32, 32, 0.8)',
  boardArrowNeutral: 'rgba(0, 48, 136, 0.8)',
  boardHighlight: 'rgba(0, 48, 136, 0.75)',
};

export const darkColors: ThemeColors = {
  screen: '#0a0a0a',
  card: '#111111',
  cardAlt: '#111111',
  groupedCard: '#1a1b1b',
  foreground: '#f5f5f5',
  foregroundSecondary: '#838383',
  foregroundMuted: '#838383',
  border: '#191919',
  borderSubtle: 'rgba(25, 25, 25, 0.7)',
  separator: 'rgba(25, 25, 25, 0.55)',
  subtle: '#111111',
  subtleStrong: '#111111',
  focus: '#346bf1',
  primary: '#346bf1',
  primaryForeground: '#ffffff',
  primaryText: '#4b7cf3',
  secondary: '#111111',
  secondaryForeground: '#f5f5f5',
  prominentAction: '#f5f5f5',
  prominentActionForeground: '#0a0a0a',
  warning: '#312108',
  warningBorder: 'rgba(254, 154, 0, 0.32)',
  warningForeground: '#ffb900',
  danger: '#301214',
  dangerBorder: 'rgba(251, 65, 74, 0.32)',
  dangerForeground: '#ff6467',
  success: 'rgba(0, 188, 125, 0.16)',
  successForeground: '#5ee9b5',
  input: '#111111',
  inputBorder: '#1e1e1e',
  placeholder: '#838383',
  icon: '#f5f5f5',
  iconMuted: '#818181',
  iconSubtle: '#818181',
  header: 'rgba(10, 10, 10, 0.97)',
  headerForeground: '#f5f5f5',
  headerBorder: '#191919',
  glassSurface: 'rgba(17, 17, 17, 0.74)',
  glassFallback: 'rgb(26, 27, 27)',
  composerSurface: 'rgb(26, 27, 27)',
  composerBorder: 'rgba(25, 25, 25, 0.8)',
  mdBody: '#f5f5f5',
  mdStrong: '#f5f5f5',
  mdLink: '#3b70f1',
  mdBlockquoteBorder: '#191919',
  mdBlockquoteBg: '#111111',
  mdCodeBg: '#111111',
  mdCodeText: '#f5f5f5',
  mdInlineCodeText: '#838383',
  mdHr: '#191919',
  userBubble: '#161616',
  userBubbleForeground: '#f5f5f5',
  userBubbleForegroundMuted: 'rgba(245, 245, 245, 0.78)',
  backdrop: 'rgba(0, 0, 0, 0.48)',
  shadow: '#000000',
  composerShadowOpacity: 0.35,
  boardLight: '#c8c9ad',
  boardDark: '#5f7346',
  boardLastMove: 'rgba(255, 214, 10, 0.36)',
  boardSelected: 'rgba(75, 124, 243, 0.42)',
  boardMoveDot: 'rgba(0, 0, 0, 0.3)',
  boardCheck: 'rgba(244, 63, 94, 0.78)',
  boardHint: 'rgba(75, 124, 243, 0.6)',
  boardCoordOnLight: '#5f7346',
  boardCoordOnDark: '#c8c9ad',
  segmentTrack: '#222222',
  segmentSelected: '#555555',
  boardArrowGood: 'rgba(21, 120, 27, 0.8)',
  boardArrowBad: 'rgba(136, 32, 32, 0.8)',
  boardArrowNeutral: 'rgba(0, 48, 136, 0.8)',
  boardHighlight: 'rgba(0, 48, 136, 0.75)',
};
