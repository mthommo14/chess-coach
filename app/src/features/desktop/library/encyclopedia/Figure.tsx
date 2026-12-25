// A figure of a note, as a chess book has it: a printed diagram, what it shows, and its moves. The diagram flies to the
// board when it is pressed, and each move lies there for as long as one points at it.
import { Fragment } from 'react';

import type { Note, NoteBoard } from '@/api/types';

import { positionsOf, type KnownLine } from '../../coach/moves';
import { Print } from '../../coach/Plate';
import { SaidMove } from '../../coach/SaidMove';
import { halfOf } from '../../coach/sheetRows';
import { ends } from '../../store/line';
import { Btn } from '../../ui';
import { captionOf, pointOf } from './shelf';

export function Figure({ note, board, asks, current, onShow }: {
  readonly note: Pick<Note, 'title' | 'game'>;
  readonly board: NoteBoard;
  /** Its move is still to be found, so nothing here says it. */
  readonly asks: boolean;
  /** It is the one on the board. */
  readonly current: boolean;
  /** Puts it on the board, after so many of its moves. */
  readonly onShow: (at: number) => void;
}) {
  const line: KnownLine = { start: board.start_fen, moves: asks ? [] : board.moves };
  const fens = positionsOf(line);
  const at = Math.min(pointOf(board, asks), fens.length - 1);
  const { head, says } = captionOf(board, note, asks);
  const first = halfOf(line.start);
  const last = (after: number) => (after > 0 ? ends(line.moves[after - 1]!.uci) : null);
  return (
    <div className={current ? 'figure now' : 'figure'} role="group" aria-label={head ?? says ?? note.title}>
      <Print of={{ fen: fens[at]!, flip: board.orientation === 'black', last: last(at), arrows: [], squares: [] }} onShow={() => onShow(at)} />
      <div>
        {head ? <h3>{head}</h3> : null}
        {says ? <p>{says}</p> : null}
        {asks ? <Btn look="pen" low icon="board" onClick={() => onShow(0)}>Try it</Btn> : null}
        {fens.length > 1 ? (
          <p className="figure-moves">
            {fens.slice(1).map((fen, index) => {
              const half = first + index;
              const number = Math.floor(half / 2);
              return (
                // The spaces are for whoever copies them. A number stays with its move at the end of a line.
                <Fragment key={index}>
                  <span>
                    {half % 2 === 0 ? <i>{number}.</i> : index === 0 ? <i>{number}...</i> : null}
                    <SaidMove number="" san={line.moves[index]!.san} fen={fen} last={last(index + 1)} onPress={() => onShow(index + 1)} />
                  </span>{' '}
                </Fragment>
              );
            })}
          </p>
        ) : null}
      </div>
    </div>
  );
}
