// The board, in plain DOM: every piece is one element that CSS moves, so a move is one style change and nothing else on
// the page is touched. The rules of a hand on it are in hand.ts, the tracking of pieces is the shared one.
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

import type { Color } from '@/api/types';
import { cellToSquare, isLightSquare, pointToSquare, squareToCell } from '@/features/board/geometry';
import { checkSquare, isPromotionMove } from '@/features/board/pieces';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { useAppearance } from '../appearance';
import { plural } from '../format';
import { colorName, turnOf } from '../store/model';
import { Arrows, SquareGrid, Strokes } from './BoardParts';
import { easingOf, isLeafing, msOf } from './glide';
import { GradeMark, WrongMark, type Marked } from './GradeMark';
import { aheadNow, aimedAt, besides, drawMore, isNext, lonePiece, ownSquares, reachOf, toneOf, type Ahead, type Drawing, type Stroke } from './hand';
import type { Point } from './ink';
import { makeInkHand } from './inkHand';
import type { Pointed } from './overlay';
import { isPen } from './pen';
import { PieceImage, pieceName } from './pieces';
import { whyNot } from './play/refused';
import { Promotion } from './Promotion';
import { piecesOf } from './said';
import { buzz, playSound, soundOf } from './sound';
import { loadSet } from './stamps';
import { follow, type Tried } from './track';


/** How far a press may wander and still be a press. A finger is less steady than a mouse. */
const SLACK = { mouse: 3, touch: 8, pen: 5 } as const;
/** So long after the pen was last over the board, what touches it is the side of the hand that holds the pen. */
const PALM = 500;

export interface DeskBoardProps {
  /** Null while it is being fetched: the empty board keeps its size, and shows no position that is not so. */
  readonly fen: string | null;
  /** Its name, where two lie beside each other. */
  readonly name?: string | null;
  readonly orientation: Color;
  readonly size: number;
  readonly lastMove?: { readonly from: string; readonly to: string } | null;
  /** The moves that the player goes along: while they are the same, another position is a step. Null when others move. */
  readonly course?: object | null;
  /** What it shows is there only for as long as somebody points at a move in a text (glimpse.ts). It comes and goes without a sound. */
  readonly glimpse?: boolean;
  /** The pieces of the side to move can be moved. */
  readonly interactive: boolean;
  /** The square of a piece that is in the hand when the board appears, to show somebody new what a press does. */
  readonly start?: string;
  readonly onMove: (uci: string) => void;
  /** The player's colour while the other side is thinking: a move of theirs can be lined up. */
  readonly ahead?: Color | null;
  /** Who has the pieces beside the player: four corners for both, a whole frame for the coach while it moves them. */
  readonly frame?: 'both' | 'coach' | null;
  /** How good the last move was: a badge on its square. */
  readonly grade?: Marked | null;
  /** The puzzle on the board is solved. The move that does it is made something of. */
  readonly solved?: boolean;
  readonly arrows?: readonly Pointed[];
  /** The squares the coach points at. */
  readonly squares?: readonly string[];
  readonly drawing?: Drawing | null;
  readonly onDraw?: (drawing: Drawing) => void;
  /** A finger or the left button draws and does not move, for who has neither a pen nor a right button. A pen always does. */
  readonly pen?: boolean;
  /** Something was pressed on the board. */
  readonly onTouch?: () => void;
  /** Grows with every move that was not the answer: the piece goes back to where it was. */
  readonly refused?: number;
  /** Why a piece does not go where it was put, in one line. */
  readonly onRefuse?: (says: string) => void;
}

const NO_SQUARES: ReadonlySet<string> = new Set();
const NO_STROKES: readonly Stroke[] = [];
const NOT_DRAWN = { strokes: NO_STROKES };

/** What the pointer is doing, from its press to its release. */
interface Held {
  readonly pointer: number;
  readonly kind: keyof typeof SLACK;
  readonly square: string;
  readonly x: number;
  readonly y: number;
  /** The board's place on the screen, read once: it cannot move under a hand. */
  readonly left: number;
  readonly top: number;
  /** The piece was in the hand already, so a press puts it down. */
  readonly again: boolean;
  /** What was in the hand before it. */
  readonly before: Picked | null;
  /** `line`: an arrow from square to square. `ink`: whatever the hand draws, and a press as long as it draws nothing. `nothing`: a press beside all pieces. */
  readonly does: 'move' | 'line' | 'ink' | 'nothing';
  /** Where it has been, for `ink`. */
  readonly points: Point[];
  readonly began: number;
  /** It went further than a press. */
  dragging: boolean;
}

/** Where a piece was let go, and how it was held, as the page draws it. */
interface Lift {
  readonly at: string;
  readonly held: string;
}

interface Picked {
  readonly fen: string;
  readonly square: string;
  /** Picked up while the other side was thinking, so it stays in the hand when their move comes. */
  readonly ahead: boolean;
}

export function DeskBoard(props: DeskBoardProps) {
  const { fen, orientation, size, interactive, onMove, lastMove: last = null } = props;
  const cell = size / 8;

  const { course = null, solved = false, refused = 0, glimpse = false } = props;
  const [track, setTrack] = useState(() => follow(null, fen, orientation, size, null, false));
  // Each of these belongs to one position.
  const [picked, setPicked] = useState<Picked | null>(fen && props.start ? { fen, square: props.start, ahead: false } : null);
  const [promotion, setPromotion] = useState<{ readonly fen: string; readonly from: string; readonly to: string } | null>(null);
  const [tried, setTried] = useState<Tried | null>(null);
  const [miss, setMiss] = useState<Tried | null>(null);
  const [won, setWon] = useState<string | null>(null);
  const [lined, setLined] = useState<Ahead | null>(null);
  const [due, setDue] = useState<{ readonly fen: string; readonly uci: string } | null>(null);
  const [drag, setDrag] = useState<{ readonly square: string; readonly code: PieceCode; readonly finger: boolean } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [live, setLive] = useState<Stroke | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [was, setWas] = useState({ course, solved, refused, glimpse });
  /** The last change was a glimpse that came or went. */
  const [glimpsed, setGlimpsed] = useState(false);
  /** For who does not see the board. The same words are said again when they are so again. */
  const say = (words: string) => setStatus((now) => (now === words ? `${words}\u00a0` : words));

  let shown = track;
  if (track.fen !== fen || track.orientation !== orientation || track.size !== size) {
    const passing = glimpse || was.glimpse;
    shown = follow(track, fen, orientation, size, tried, passing || (course !== null && course === was.course));
    setTrack(shown);
    if (glimpsed !== passing) setGlimpsed(passing);
    if (passing) {
      // What is in the hand is there again when nobody points any more, and only what is over is not shown once more.
      if (won) setWon(null);
      if (miss) setMiss(null);
    } else if (track.fen !== fen) {
      // What was in the hand is not in it again when the same position comes back.
      if (picked && !(picked.ahead && fen && isNext(picked.fen, fen))) setPicked(null);
      if (promotion) setPromotion(null);
      if (status) setStatus('');
      if (tried) setTried(null);
      if (miss) setMiss(null);
    }
  }
  if (was.course !== course || was.solved !== solved || was.refused !== refused || was.glimpse !== glimpse) {
    setWas({ course, solved, refused, glimpse });
    if (was.solved !== solved) setWon(solved && shown.glide ? fen : null);
    if (was.refused !== refused) {
      // Asking for the answer counts like a wrong move, and then no piece comes back.
      setMiss(refused > was.refused ? tried : null);
      setTried(null);
    }
  }

  const next = lined && fen && !glimpse ? aheadNow(lined, fen) : 'wait';
  if (fen && next !== 'wait') {
    setLined(null);
    if (next !== 'drop') {
      setDue({ fen, uci: next.uci });
      setTried({ fen, from: next.uci.slice(0, 2), to: next.uci.slice(2, 4), dragged: false });
    }
  }

  const turn = fen ? turnOf(fen) : 'white';
  const early = fen !== null && !interactive && props.ahead && props.ahead !== turn ? props.ahead : null;
  const mover = interactive ? turn : early;
  // The position is read once: the board is drawn again for each size of it, and for each square that a piece is pulled over.
  const own = useMemo(() => (fen && mover ? ownSquares(fen, mover) : NO_SQUARES), [fen, mover]);
  const lone = useMemo(() => (fen && mover ? lonePiece(fen, mover) : null), [fen, mover]);
  const check = useMemo(() => (fen ? checkSquare(fen) : null), [fen]);
  const inHand = picked && fen && own.has(picked.square) && (picked.fen === fen || (picked.ahead && isNext(picked.fen, fen))) ? picked.square : null;
  const targets = fen && inHand ? (reachOf(fen, early).get(inHand) ?? []) : [];
  const promoting = promotion?.fen === fen ? promotion : null;
  const waiting = early && lined?.fen === fen ? lined : null;
  const drawn = props.drawing && props.drawing.fen === fen ? props.drawing : NOT_DRAWN;
  const at = new Map(shown.pieces.map((piece) => [piece.square, piece.code]));

  const wrap = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const held = useRef<Held | null>(null);
  /** The piece that nobody has picked up themselves yet: the first press on it does not put it down. */
  const offered = useRef(props.start);
  const pointer = useRef({ x: 0, y: 0 });
  const picture = useRef<SVGSVGElement>(null);
  const [inkHand] = useState(makeInkHand);
  /** When a pen was last over the board, or on it. */
  const penAt = useRef(-Infinity);
  const lift = useRef<Lift | null>(null);
  /** Pieces that are on their way by themselves. The next press ends that, and so does another position, which they are not of. */
  const ways = useRef<readonly Animation[]>([]);
  const endWays = () => {
    for (const way of ways.current) way.cancel();
    ways.current = [];
  };

  const place = (square: string) => {
    const { col, row } = squareToCell(square, orientation);
    return `translate(${col * cell}px, ${row * cell}px)`;
  };
  /** The corner of a square for its badge. In the last column that is the edge of the board. */
  const corner = (square: string) => ({ style: { transform: place(square) }, 'data-last': squareToCell(square, orientation).col === 7 ? '' : undefined });
  const aim = (from: string, to: string | null): string | null => {
    if (!fen || !to || from === to) return null;
    const reach = reachOf(fen, early);
    if (early) return reach.get(from)?.includes(to) ? to : null;
    return aimedAt(fen, reach, from, to);
  };

  /** Lets the piece of `square` down from where a hand held it: there, or on `to`. */
  const letDown = (square: string, { at: from, held: how }: Lift, time: '--settle' | '--back', to = square) => {
    const node = root.current?.querySelector<HTMLElement>(`[data-on="${square}"]`);
    if (!node) return;
    const timing = { duration: msOf(node, time), easing: easingOf(node, '--out') };
    ways.current = [
      node.animate([{ transform: from, zIndex: 3 }, { transform: place(to), zIndex: 3 }], timing),
      node.firstElementChild!.animate([{ transform: how }, { transform: 'none' }], timing),
    ];
  };

  /** The move was not the answer: the piece goes there, stands for a moment under its mark, and comes back. */
  const comeBack = ({ from, to, dragged }: Tried) => {
    const node = root.current?.querySelector<HTMLElement>(`[data-on="${from}"]`);
    if (!node) return;
    const [there, stands, home] = [msOf(node, dragged ? '--settle' : '--slide-press'), msOf(node, '--stands'), msOf(node, '--back')];
    const duration = there + stands + home;
    const easing = easingOf(node, '--out');
    const hand = dragged ? lift.current : null;
    endWays();
    ways.current = [
      node.animate(
        [
          { transform: hand?.at ?? place(from), zIndex: 3, easing },
          { transform: place(to), zIndex: 3, offset: there / duration },
          { transform: place(to), zIndex: 3, offset: (there + stands) / duration, easing },
          { transform: place(from), zIndex: 3 },
        ],
        { duration },
      ),
      // What it would have taken is out of sight meanwhile.
      ...[root.current!.querySelector(`[data-on="${to}"]`)?.animate([{ opacity: 1 }, { opacity: 0, offset: there / duration }, { opacity: 0, offset: (there + stands) / duration }, { opacity: 1 }], { duration }) ?? []].flat(),
      ...(hand ? [node.firstElementChild!.animate([{ transform: hand.held }, { transform: 'none' }], { duration: there, easing })] : []),
    ];
    playSound('move', dragged ? 0 : there);
  };

  const play = (from: string, to: string, dragged: boolean) => {
    if (!fen) return;
    if (early) {
      setLined({ fen, from, to });
      setPicked(null);
      say(`${pieceName(at.get(from)!)} to ${to} next, if it can`);
      // It stays where it is until its move is played.
      if (dragged && lift.current) letDown(from, lift.current, '--back');
      return;
    }
    setTried({ fen, from, to, dragged });
    if (isPromotionMove(fen, from, to)) {
      setPromotion({ fen, from, to });
      // It is down when it is asked what it becomes, and not once more when that is said.
      if (dragged && lift.current) letDown(from, lift.current, '--settle', to);
      lift.current = null;
      return;
    }
    setPicked(null);
    onMove(from + to);
  };

  /** Says why a piece did not go there, and shows the king that is in check. */
  const refuse = (from: string, to: string) => {
    if (!fen) return;
    const says = early ? 'That piece cannot go there.' : whyNot(fen, from, to);
    say(says);
    props.onRefuse?.(says);
    if (check) root.current?.querySelector('.check')?.animate([{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }], { duration: 260, iterations: 2 });
  };

  /** Enter on a square: pick a piece up, say where it goes, or put it down. False when there is nothing of that to do. */
  const activate = (square: string): boolean => {
    if (!mover || !fen) return false;
    const to = inHand && aim(inHand, square);
    if (inHand && to) play(inHand, to, false);
    else if (own.has(square) && (square !== inHand || offered.current === square)) {
      offered.current = undefined;
      setPicked({ fen, square, ahead: early !== null });
      say(`${pieceName(at.get(square)!)} on ${square}, ${plural(reachOf(fen, early).get(square)?.length ?? 0, 'move')}`);
    } else if (inHand) {
      setPicked(null);
      if (square === inHand) say(`${pieceName(at.get(square)!)} put down`);
      else refuse(inHand, square);
    } else {
      // The piece that has just moved is where the hand still is: whoever presses again wants to go on.
      if (at.has(square) && square !== last?.to && reachOf(fen, early).size > 0) say(`${colorName(mover)} to move`);
      return false;
    }
    return true;
  };

  // ---------- pointer ----------

  const moveGhost = () => {
    const hand = held.current;
    if (hand && ghost.current) ghost.current.style.transform = `translate(${pointer.current.x - hand.left - cell / 2}px, ${pointer.current.y - hand.top - cell / 2}px)`;
  };
  // The piece must be under the pointer on the very frame it is lifted.
  useLayoutEffect(() => {
    if (drag) moveGhost();
  });

  const letGo = () => {
    held.current = null;
    inkHand.drop();
    setDrag(null);
    setOver(null);
    setLive(null);
  };
  const draw = (strokes: readonly Stroke[]) => {
    if (fen && strokes !== drawn.strokes) props.onDraw?.({ fen, strokes });
  };

  /** A press on a square plays a move, or picks a piece up. True when that is in the hand now and can be dragged. */
  const pressOn = (square: string): boolean => {
    setLined(null);
    props.onTouch?.();
    setFocus(square);
    if (!mover || !fen) return false;
    const to = inHand && aim(inHand, square);
    if (inHand && to) {
      play(inHand, to, false);
      return false;
    }
    if (!own.has(square)) {
      setPicked(null);
      if (inHand) refuse(inHand, square);
      return false;
    }
    if (inHand !== square) setPicked({ fen, square, ahead: early !== null });
    return true;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const kind = event.pointerType === 'touch' || event.pointerType === 'pen' ? event.pointerType : 'mouse';
    if (kind === 'pen') {
      penAt.current = event.timeStamp;
      // The side of the hand can come down before the pen does, and never meant a piece.
      if (held.current?.kind === 'touch') {
        setPicked(held.current.before);
        letGo();
      }
    } else if (kind === 'touch' && event.timeStamp - penAt.current < PALM) return;
    // A second finger, while the first has something in hand.
    if (promoting || held.current || !fen) return;
    endWays();
    setMiss(null);
    const { left, top } = root.current!.getBoundingClientRect();
    const { clientX: x, clientY: y, pointerId } = event;
    const square = pointToSquare(x - left, y - top, size, orientation);
    if (!square) return;
    const right = event.button === 2 || (event.button === 0 && event.ctrlKey);
    if (event.button !== 0 && !right) return;
    pointer.current = { x, y };
    const again = inHand === square && offered.current !== square;
    offered.current = undefined;
    const hold = (does: Held['does']) => {
      held.current = { pointer: pointerId, kind, square, x, y, left, top, again, before: picked, does, points: [{ x: (x - left) / cell, y: (y - top) / cell }], began: event.timeStamp, dragging: false };
      root.current!.setPointerCapture(pointerId);
    };
    if (right || props.pen) {
      if (!props.onDraw) return;
      hold(right ? 'line' : 'ink');
      if (right) setLive({ from: square, to: square, tone: toneOf(event) });
    } else if (kind === 'pen' && props.onDraw) hold('ink');
    else {
      const free = !inHand;
      if (pressOn(square)) hold('move');
      else if (free) hold('nothing');
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'pen') penAt.current = event.timeStamp;
    const hand = held.current;
    if (!hand || hand.pointer !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    pointer.current = { x, y };
    // The other button, pressed as well, takes it all back.
    if (event.buttons === 3) {
      letGo();
      return;
    }
    const square = pointToSquare(x - hand.left, y - hand.top, size, orientation);
    if (hand.does === 'line') {
      const tone = toneOf(event);
      if (!square) setLive(null);
      else if (live?.to !== square || live.tone !== tone) setLive({ from: hand.square, to: square, tone });
      return;
    }
    const near = !hand.dragging && Math.hypot(x - hand.x, y - hand.y) < SLACK[hand.kind];
    if (hand.does === 'ink') {
      // A browser that is asked tells of all the places the pen has been at since the last time.
      const all = event.nativeEvent.getCoalescedEvents?.() ?? [];
      const points = (all.length > 0 ? all : [event]).map((one) => ({ x: (one.clientX - hand.left) / cell, y: (one.clientY - hand.top) / cell }));
      if (hand.dragging) inkHand.go(points);
      else hand.points.push(...points);
      if (hand.dragging || near) return;
      hand.dragging = true;
      props.onTouch?.();
      inkHand.begin(picture.current!, hand.points, hand.began, toneOf(event));
      return;
    }
    if (near) return;
    if (!hand.dragging) {
      hand.dragging = true;
      const code = at.get(hand.square);
      if (hand.does === 'nothing' || !code || !own.has(hand.square)) return;
      setDrag({ square: hand.square, code, finger: hand.kind === 'touch' });
    }
    if (hand.does === 'nothing') return;
    moveGhost();
    const to = aim(hand.square, square);
    if (to !== over) setOver(to);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'pen') penAt.current = event.timeStamp;
    const hand = held.current;
    if (!hand || hand.pointer !== event.pointerId) return;
    const square = pointToSquare(event.clientX - hand.left, event.clientY - hand.top, size, orientation);
    lift.current = ghost.current && { at: ghost.current.style.transform, held: getComputedStyle(ghost.current.firstElementChild!).transform };
    const inked = hand.does === 'ink' && hand.dragging && fen ? inkHand.lift(event.timeStamp, { fen, orientation }, drawn, toneOf(event)) : null;
    letGo();
    if (hand.does === 'line' || (hand.does === 'ink' && !hand.dragging && props.pen)) {
      if (square) draw(drawMore(drawn, [{ from: hand.square, to: hand.does === 'line' ? square : hand.square, tone: toneOf(event) }]));
      return;
    }
    if (inked) {
      draw(inked);
      return;
    }
    if (!hand.dragging) {
      if (hand.does === 'nothing') draw(NO_STROKES);
      // A pen says only when it is lifted that it did not mean to draw.
      else if (hand.does === 'ink' ? pressOn(hand.square) && hand.again : hand.again) setPicked(null);
      return;
    }
    if (hand.does === 'nothing') return;
    const to = own.has(hand.square) ? aim(hand.square, square) : null;
    if (to) {
      play(hand.square, to, true);
      return;
    }
    if (lift.current) letDown(hand.square, lift.current, '--back');
    if (square && square !== hand.square) refuse(hand.square, square);
  };

  // On an iPad quick lines of the Pencil go missing while the browser asks itself whether they are handwriting (Scribble).
  useEffect(() => {
    const node = root.current!;
    const onTouch = (event: TouchEvent) => {
      if (event.cancelable && [...event.changedTouches].some(isPen)) event.preventDefault();
    };
    node.addEventListener('touchstart', onTouch, { passive: false });
    return () => node.removeEventListener('touchstart', onTouch);
  }, []);

  // The finger was the first of two that take the whole board (shell/boards/usePinch.ts), and never meant a piece.
  const onPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (held.current?.pointer !== event.pointerId) return;
    letGo();
    setPicked(null);
  };

  // ---------- keyboard ----------

  const focusSquare = (square: string) => {
    setFocus(square);
    root.current?.querySelector<HTMLElement>(`[data-square="${square}"]`)?.focus({ preventScroll: true });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && (held.current || inHand || waiting)) {
      letGo();
      setPicked(null);
      setLined(null);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const square = (event.target as HTMLElement).dataset.square;
    if (!square || event.ctrlKey || event.metaKey || event.altKey) return;
    const { col, row } = squareToCell(square, orientation);
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (step) {
      const next = cellToSquare(col + step[0]!, row + step[1]!, orientation);
      if (next) focusSquare(next);
    } else if (event.key === 'p' || event.key === 'P') {
      if (fen) say(piecesOf(fen));
      // A key that has nothing to do on the board is one for the page: it goes on to the next puzzle.
    } else if ((event.key !== 'Enter' && event.key !== ' ') || !activate(square)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  // ---------- what follows from a new position ----------

  // A move that was lined up is played on the very position it was waiting for.
  const answered = useRef(due);
  useEffect(() => {
    if (!due || due === answered.current || due.fen !== fen || !interactive) return;
    answered.current = due;
    onMove(due.uci);
  }, [due, fen, interactive, onMove]);

  // Before the page is drawn, because it says how long the pieces of this very change take.
  const changed = useRef(-Infinity);
  /** The position whose solving was heard already. */
  const heard = useRef<string | null>(null);
  const onChange = useEffectEvent((now: number) => {
    endWays();
    const board = wrap.current!;
    const leafing = isLeafing(shown.way, now - changed.current);
    board.toggleAttribute('data-leaf', leafing);
    changed.current = now;
    if (!shown.fen || !shown.glide || glimpsed) return;
    const sound = won === shown.fen ? 'solved' : soundOf(shown.fen, shown.takes);
    // To ask the page for a time makes it work out every style at once: not between two frames of a held key.
    playSound(sound, leafing ? 0 : msOf(board, '--glide'));
    if (sound === 'solved') heard.current = won;
    if (shown.put && lift.current) letDown(shown.put, lift.current, '--settle');
    if (shown.way === 'drag' || shown.way === 'press') buzz(sound === 'move' || sound === 'capture' ? 8 : 16);
  });
  useLayoutEffect(() => onChange(performance.now()), [shown]);

  // A move that was looked at first has been on the board for a while when it turns out to be right.
  const onWon = useEffectEvent(() => {
    if (won !== null && heard.current !== won) playSound('solved');
    heard.current = won;
  });
  useLayoutEffect(() => onWon(), [won]);

  const onMiss = useEffectEvent((what: Tried) => comeBack(what));
  useLayoutEffect(() => {
    if (miss) onMiss(miss);
  }, [miss]);

  // A piece that the position needs next is there before it does.
  const { pieces: set } = useAppearance();
  useEffect(() => void loadSet(set).catch(() => undefined), [set]);

  const stop = focus ?? inHand ?? lone ?? cellToSquare(0, 7, orientation)!;
  const shade = (square: string) => (isLightSquare(square) ? 'on-l' : 'on-d');
  const tile = (square: string, name: string, key = name) => <i key={`${key}${square}`} className={`sq ${name} ${shade(square)}`} style={{ transform: place(square) }} />;

  return (
    <div ref={wrap} className={`board-wrap${props.frame ? ` ${props.frame}` : ''}${props.grade && last ? ' marked' : ''}`} data-way={shown.way} style={{ width: size, height: size, ['--cell' as string]: `${cell}px` }}>
      {props.frame === 'both' ? ['a', 'b', 'c', 'd'].map((corner) => <span key={corner} className={`corner ${corner}`} />) : null}
      <div
        ref={root}
        className={`desk${shown.glide ? '' : ' still'}${drag ? ' dragging' : ''}${props.pen ? ' pen' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={onKeyDown}
        data-testid="desk-board"
        data-fen={fen ?? ''}
        aria-busy={fen === null || undefined}
      >
        <div className="under" aria-hidden>
          {last ? [last.from, last.to].map((square) => tile(square, 'last')) : null}
          {waiting ? [waiting.from, waiting.to].map((square) => tile(square, 'lined')) : null}
          {inHand ? tile(inHand, 'held') : null}
          {check ? tile(check, 'check') : null}
          {won !== null && won === fen && last ? tile(last.to, 'won') : null}
          {(props.squares ?? []).map((square) => tile(square, 'point'))}
        </div>

        <div aria-hidden>
          {shown.taken.map((piece) => (
            <div key={`x${piece.id}-${fen}`} className="pc taken" style={{ transform: place(piece.square) }}>
              <PieceImage code={piece.code} />
            </div>
          ))}
          {shown.pieces.map(({ id, code, square }) => {
            const name = [
              'pc',
              own.has(square) && 'mine',
              shown.moved.has(id) && 'moved',
              (shown.put === square || (promoting?.from === square && tried?.dragged)) && 'put',
              drag?.square === square && 'lifted',
            ];
            return (
              // While it is asked what a pawn becomes, the pawn stands on the last square.
              <div key={id} className={name.filter(Boolean).join(' ')} data-on={square} style={{ transform: place(promoting?.from === square ? promoting.to : square) }}>
                <PieceImage code={code} />
              </div>
            );
          })}
        </div>

        <div aria-hidden>
          {targets.map((square) => tile(square, `${at.has(square) ? 'take' : 'dot'}${square === over ? ' on' : ''}`, 'to'))}
          {over && !targets.includes(over) ? tile(over, 'dot on', 'to') : null}
        </div>

        <Arrows arrows={props.arrows ?? []} orientation={orientation} />
        <Strokes strokes={besides(drawn, props.arrows ?? [], props.squares ?? [])} live={live} orientation={orientation} />
        <svg ref={picture} className="over" viewBox="0 0 8 8" aria-hidden />
        <SquareGrid
          about="P says where the pieces are"
          orientation={orientation}
          label={[...(props.name ? [props.name, 'chessboard'] : ['Chessboard']), fen ? `${turn === 'white' ? 'White' : 'Black'} to move` : 'still empty'].join(', ')}
          readOnly={!mover}
          pieces={at}
          selected={inHand}
          targets={targets}
          check={check}
          stop={stop}
        />
      </div>

      {props.grade && last ? (
        <i key={`${fen}${props.grade}`} className="sq at-badge" {...corner(last.to)}>
          <GradeMark grade={props.grade} />
        </i>
      ) : null}
      {miss ? (
        <i key={refused} className="sq at-badge missed" {...corner(miss.to)}>
          <WrongMark />
        </i>
      ) : null}
      {drag ? (
        <div ref={ghost} className={`ghost${drag.finger ? ' finger' : ''}`} aria-hidden>
          <PieceImage code={drag.code} />
        </div>
      ) : null}
      {promoting ? (
        <Promotion
          square={promoting.to}
          orientation={orientation}
          onChoose={(piece) => {
            setPromotion(null);
            setPicked(null);
            focusSquare(promoting.to);
            onMove(promoting.from + promoting.to + piece);
          }}
          onCancel={() => {
            setPromotion(null);
            setTried(null);
            focusSquare(promoting.from);
          }}
        />
      ) : null}
      <span className="sr-only" role="status">
        {status}
      </span>
    </div>
  );
}
