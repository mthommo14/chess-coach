// A printed diagram that is pressed flies to the board and turns into it. The board itself has the new position at once, and
// what flies are pictures over it: the print, growing, over the board as it was. When the print has arrived both are gone,
// and what is seen under them is the same position in the same place. So nothing waits for the flight, and it can be broken
// off at any moment.
import { easingOf, msOf } from '../board/glide';
import type { Rect } from '../geometry';
import { table } from '../shell/table/things';

/** The print keeps its hatching for this share of the way, and has turned into the board at the second. */
const PRINTED_UNTIL = 0.1;
const BOARD_FROM = 0.55;

/** The one on show, where two lie beside each other. */
const BOARD = '#board .board-wrap';

let landing: (() => void) | null = null;

/** Where the squares of the board are, or are on their way to. */
function squares(): Rect | null {
  const board = document.querySelector(BOARD);
  if (!board) return null;
  const { left: x, top: y, width } = board.getBoundingClientRect();
  const [seen, place] = [table.mover(table.meant())?.seen(), table.plan()?.things[table.meant()]];
  if (!seen || !place || seen.w === 0) return { x, y, w: width, h: width };
  const grows = place.w / seen.w;
  const w = width * grows;
  return { x: place.x + (x - seen.x) * grows, y: place.y + (y - seen.y) * grows, w, h: w };
}

const isSame = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1;

/** The board as it is now, as a picture that lies on it. Nothing in it can be pressed, read out or found. */
function pictureOfBoard(): HTMLElement | null {
  const board = document.querySelector<HTMLElement>(BOARD);
  if (!board?.parentElement) return null;
  const picture = board.cloneNode(true) as HTMLElement;
  picture.querySelector('.grid')?.remove();
  for (const one of picture.querySelectorAll('[data-testid], [role]')) {
    one.removeAttribute('data-testid');
    one.removeAttribute('role');
  }
  picture.setAttribute('aria-hidden', 'true');
  picture.inert = true;
  picture.classList.add('as-it-was');
  picture.style.top = `${board.offsetTop}px`;
  picture.style.left = `${board.offsetLeft}px`;
  return picture;
}

function flightOf(diagram: SVGElement, size: number): { readonly flying: HTMLElement; readonly print: SVGElement } {
  const flying = document.createElement('div');
  flying.className = 'flying';
  flying.setAttribute('aria-hidden', 'true');
  flying.dataset['thread'] = diagram.closest<HTMLElement>('[data-thread]')?.dataset['thread'] ?? 'plain';
  flying.style.width = flying.style.height = `${size}px`;
  const without = (what: string) => {
    const one = diagram.cloneNode(true) as SVGElement;
    for (const part of one.querySelectorAll(what)) part.remove();
    return one;
  };
  const [print, men] = [without('.men'), without('.print')];
  // Under the print is the board it turns into, and that has its last move marked as well.
  flying.append(without('.men, .print > :not(.last)'), print, men);
  return { flying, print };
}

/** Lets `diagram` fly to the board, and does `show`, which puts its position there. */
export function fly(diagram: SVGElement, show: () => void) {
  landing?.();
  const app = document.querySelector('.app');
  const from = diagram.getBoundingClientRect();
  const before = squares();
  const ms = msOf(diagram, '--fly');
  if (!app || !before || ms <= 1 || from.width === 0) return show();
  const was = pictureOfBoard();
  const board = document.querySelector(BOARD);
  if (was) board!.after(was);
  show();
  let going: readonly Animation[] = [];
  let flying: HTMLElement | null = null;
  const quit = new AbortController();
  const land = () => {
    cancelAnimationFrame(frame);
    quit.abort();
    for (const one of going) one.cancel();
    flying?.remove();
    was?.remove();
    if (landing === land) landing = null;
  };
  landing = land;
  // The table may have to make room first: a phone lets its sheet down, and the board grows.
  const frame = requestAnimationFrame(() => {
    const to = squares();
    if (!to) return land();
    if (!isSame(before, to)) was?.remove();
    const made = flightOf(diagram, to.w);
    flying = made.flying;
    app.append(flying);
    const timing = { duration: ms, easing: easingOf(diagram, '--drawer'), fill: 'both' } as const;
    going = [
      flying.animate([{ transform: `translate(${from.left}px, ${from.top}px) scale(${from.width / to.w})` }, { transform: `translate(${to.x}px, ${to.y}px)` }], timing),
      made.print.animate([{ opacity: 1 }, { opacity: 1, offset: PRINTED_UNTIL }, { opacity: 0, offset: BOARD_FROM }, { opacity: 0 }], { duration: ms, fill: 'both' }),
    ];
    going[0]!.onfinish = land;
  });
  // A hand that goes on has the board at once.
  for (const kind of ['pointerdown', 'keydown'] as const) window.addEventListener(kind, land, { capture: true, passive: true, signal: quit.signal });
}
