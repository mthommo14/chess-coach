// How wide a text is in the pill, before it is drawn there.

/** `--t-key` in `tokens.css`, which is a little wider than the letters of the other words. */
const FONT = '580 15px Commissioner, "Commissioner Stand-in", system-ui, sans-serif';
/** For where nothing can be drawn, as in a test. */
const LETTER = 7.6;

const known = new Map<string, number>();
let pen: CanvasRenderingContext2D | null | undefined;

function begin(): CanvasRenderingContext2D | null {
  const made = typeof document.createElement('canvas').getContext === 'function' ? document.createElement('canvas').getContext('2d') : null;
  if (made) made.font = FONT;
  // What was measured before the letters were there was measured with others.
  document.fonts?.addEventListener('loadingdone', () => known.clear());
  return made;
}

export function textWidth(text: string): number {
  const before = known.get(text);
  if (before !== undefined) return before;
  // `null` is an answer too: there is no canvas here.
  if (pen === undefined) pen = begin();
  const width = pen ? pen.measureText(text).width : text.length * LETTER;
  known.set(text, width);
  return width;
}
