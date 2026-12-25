// The hand that draws on a board: its line is seen as it is drawn, and goes as the shape that it means comes. A pen tells
// where it is more often than a page is drawn, so the line is no state: it is put into the picture here.
import type { ArrowTone, Color } from '@/api/types';

import type { Drawn, Stroke } from '../store/model';
import { drawMore, sense, strokesOf } from './hand';
import { HALF_WAITS, readInk, type Before, type Point } from './ink';

const SVG = 'http://www.w3.org/2000/svg';
/** The longest that a line takes to go. Longer than any time in tokens.css, which says how long it is seen to. */
const GOES = 400;

const n = (value: number) => String(Math.round(value * 1000) / 1000);

/** Through the points without a corner at any of them, also where a fast hand has left them far apart. */
export function lineThrough(points: readonly Point[]): string {
  const [first, ...rest] = points;
  if (!first) return '';
  const curves = rest.map((point, index) => {
    const next = rest[index + 1];
    const to = next ? { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 } : point;
    return `Q${n(point.x)} ${n(point.y)} ${n(to.x)} ${n(to.y)}`;
  });
  return `M${n(first.x)} ${n(first.y)}${curves.join('')}`;
}

/** A line in the picture: twice, because a light edge keeps it apart from the squares. */
function newLine(picture: SVGSVGElement, tone: ArrowTone): SVGGElement {
  const line = document.createElementNS(SVG, 'g');
  line.setAttribute('class', `stroke by-hand ${tone}`);
  for (const name of ['case', '']) {
    const path = document.createElementNS(SVG, 'path');
    if (name) path.setAttribute('class', name);
    line.append(path);
  }
  picture.append(line);
  return line;
}

function goAway(line: SVGGElement, after = 0) {
  line.style.animationDelay = `${after}ms`;
  line.classList.add('gone');
  setTimeout(() => line.remove(), after + GOES);
}

interface Last {
  readonly before: Before;
  readonly line: SVGGElement;
  /** What was drawn before it, and with it. */
  readonly was: Pick<Drawn, 'strokes' | 'asked'>;
  readonly is: readonly Stroke[];
}

export function makeInkHand() {
  let now: { readonly points: Point[]; readonly began: number; readonly line: SVGGElement } | null = null;
  let last: Last | null = null;
  const drop = () => {
    now?.line.remove();
    now = null;
  };
  return {
    /** The hand draws, and has been through these points. */
    begin(picture: SVGSVGElement, points: readonly Point[], began: number, tone: ArrowTone) {
      drop();
      now = { points: [], began, line: newLine(picture, tone) };
      this.go(points);
    },
    go(points: readonly Point[]) {
      if (!now) return;
      now.points.push(...points);
      const path = lineThrough(now.points);
      for (const node of now.line.children) node.setAttribute('d', path);
    },
    /** The hand is lifted: all that is drawn now. */
    lift(ended: number, on: { readonly fen: string; readonly orientation: Color }, was: Pick<Drawn, 'strokes' | 'asked'>, tone: ArrowTone): readonly Stroke[] {
      if (!now) return was.strokes;
      const { points, began, line } = now;
      now = null;
      const ink = { points, began, ended };
      const shape = readInk(ink, last?.before ?? null, on.orientation, sense(on.fen, was.strokes));
      if (shape?.kind === 'cross' && shape.before && last) {
        // What its first half was taken for goes again.
        const from = last.is === was.strokes ? last.was : was;
        goAway(last.line);
        goAway(line);
        last = null;
        return drawMore(from, strokesOf(shape, tone));
      }
      goAway(line, shape?.kind === 'half' ? HALF_WAITS : 0);
      const drawn = shape ? strokesOf(shape, tone) : [];
      const is = drawn.length > 0 ? drawMore(was, drawn) : was.strokes;
      last = { before: { ink, shape }, line, was, is };
      return is;
    },
    /** It was not meant. */
    drop,
  };
}
export type InkHand = ReturnType<typeof makeInkHand>;
