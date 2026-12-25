// Questions about what is drawn on the board. Pure.
import type { BoardState } from '@/api/types';
import { placementFromFen } from '@/features/board/pieces';
import type { TranscriptItem } from '@/features/chat/chatReducer';

import { sense } from '../board/hand';
import { pieceName } from '../board/pieces';
import type { Board, Drawn } from '../store/model';
import { isFinding } from '../store/status';
import type { Offer, Offers } from './offers';
import { typedMove } from './typed';

const PRESS = { detail: null, start: null };

/** What a press that asks about it says. The coach has the drawing itself, so the words only say what kind of question it is. */
export function questionAbout({ fen, strokes }: Drawn): string {
  const arrows = strokes.filter(({ from, to }) => from !== to);
  const marks = strokes.filter(({ from, to }) => from === to);
  const crosses = marks.filter(({ tone }) => tone === 'bad');
  if ((arrows.length > 0 && marks.length > 0) || (crosses.length > 0 && crosses.length < marks.length)) return 'What do you think of this?';
  if (arrows.length > 1) return arrows.every(({ from }) => from === arrows[0]!.from) ? 'Which of these is better?' : 'What do you think of this plan?';
  if (arrows.length === 1) return sense(fen, [])(arrows[0]!.from, arrows[0]!.to) ? 'What about this move?' : 'What about this?';
  if (crosses.length > 0) {
    const gone = placementFromFen(fen).filter(({ square }) => crosses.some(({ from }) => from === square));
    if (gone.length === 1 && crosses.length === 1) return `What about getting rid of this ${pieceName(gone[0]!.code).split(' ').at(-1)}?`;
    if (gone.length > 1) return 'What about getting rid of these?';
  }
  return marks.length === 1 ? 'What about this square?' : 'What about these squares?';
}

/**
 * The press for what is drawn: it asks the coach. Where there is a move to find, the coach does not say whether it is right, so
 * there the press plays the first move that was drawn, and there is none for anything else.
 */
export function pressFor(board: Board, drawn: Drawn): Offer | null {
  if (!isFinding(board)) return { ...PRESS, label: questionAbout(drawn), message: questionAbout(drawn) };
  const first = drawn.strokes.find(({ from, to }) => from !== to);
  // A pawn on the last square becomes a queen.
  const text = ['', 'q'].map((piece) => `${first?.from}${first?.to}${piece}`).find((uci) => typedMove(board, uci));
  if (!text) return null;
  // That it is check or mate would say too much.
  const label = `Play ${typedMove(board, text)!.san.replace(/[+#]$/, '')}`;
  return { ...PRESS, label, message: label, act: { kind: 'move', uci: text } };
}

/** With that press: the first of what the app offers by itself (`own`), and after the answers that the coach waits for. */
export function withDrawing(offers: Offers | null, own: boolean, press: Offer): Offers {
  if (offers && !own) return { ...offers, options: [...offers.options, press] };
  return { prompt: press.act ? 'Is that it? Play it and see' : 'The coach sees what you drew', options: [press, ...(offers?.options ?? [])] };
}

/**
 * The questions that came with something newly drawn, by their id, with the board it was drawn on. A drawing stays on the
 * board, and goes with every question until it is gone.
 */
export function drewWith(items: readonly TranscriptItem[]): ReadonlyMap<string, BoardState> {
  const out = new Map<string, BoardState>();
  let before = '';
  for (const item of items) {
    if (item.kind !== 'user') continue;
    const drew = item.board?.drawn ? JSON.stringify([item.board.fen, item.board.drawn]) : '';
    if (drew !== '' && drew !== before) out.set(item.id, item.board!);
    before = drew;
  }
  return out;
}
