// The pieces of a small board as one picture. Among all the boards hundreds of pieces are in sight, and an element of the page
// for each of them is more than a frame has time for. So each piece of a set is drawn once in each size, and then only
// copied to where it stands.
import type { PieceCode } from '@/features/board/pieceSvgs';

import type { PieceSet } from '../appearance';
import { pieceUrl } from './pieces';

const CODES: readonly PieceCode[] = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];

type Images = readonly HTMLImageElement[];
const loaded = new Map<PieceSet, Images>();
const loading = new Map<PieceSet, Promise<Images>>();
/** All pieces of a set beside each other, by the set and their size. */
const strips = new Map<string, HTMLCanvasElement>();

/** In ordinary memory. On the graphics card each canvas is a layer of its own, and forty layers cost more than forty boards. */
const penOf = (canvas: HTMLCanvasElement) => canvas.getContext('2d', { willReadFrequently: true })!;

const load = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`No ${url}`));
    image.src = url;
  });

/** Fetches a set whole, and keeps it: then no piece of it is still on its way when a position needs it. */
export function loadSet(set: PieceSet): Promise<Images> {
  const known = loading.get(set);
  if (known) return known;
  const all = Promise.all(CODES.map((code) => load(pieceUrl(set, code))));
  loading.set(set, all);
  all.then(
    (images) => loaded.set(set, images),
    // Asked for again with the next board.
    () => loading.delete(set),
  );
  return all;
}

function stripOf(set: PieceSet, images: Images, side: number): HTMLCanvasElement {
  const id = `${set} ${side}`;
  const known = strips.get(id);
  if (known) return known;
  const strip = document.createElement('canvas');
  strip.width = side * CODES.length;
  strip.height = side;
  const pen = penOf(strip);
  images.forEach((image, index) => pen.drawImage(image, index * side, 0, side, side));
  strips.set(id, strip);
  return strip;
}

/** A piece, and the column and the row of its square as they are seen. */
export interface Stamp {
  readonly code: PieceCode;
  readonly col: number;
  readonly row: number;
}

/** Draws the pieces into a canvas that is so many pixels of the screen wide: at once, or as soon as their set is there. Gives back what calls that off. */
export function stamp(canvas: HTMLCanvasElement, wide: number, set: PieceSet, pieces: readonly Stamp[]): () => void {
  let wanted = true;
  // This also clears it: what it showed before is another position.
  canvas.width = wide;
  canvas.height = wide;
  const draw = (images: Images, of = set) => {
    if (!wanted) return;
    const side = Math.round(wide / 8);
    const strip = stripOf(of, images, side);
    const pen = penOf(canvas);
    for (const { code, col, row } of pieces) pen.drawImage(strip, CODES.indexOf(code) * side, 0, side, side, Math.round((col * wide) / 8), Math.round((row * wide) / 8), side, side);
  };
  const images = loaded.get(set);
  if (images) draw(images);
  // The app's own pieces are always there, and an empty board would say something that is not so.
  else loadSet(set).then(draw, () => loadSet('classic').then((classic) => draw(classic, 'classic')));
  return () => void (wanted = false);
}
