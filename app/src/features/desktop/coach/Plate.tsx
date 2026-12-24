// Where the coach shows something, a printed diagram stands in the words, as in a chess book. A demonstration is a plate of
// its own: the diagram, what it shows, and its moves. A moment of a game is a smaller one at the side of what is said of it.
import { Fragment } from 'react';

import type { BoardEvent } from '@/api/types';

import { Btn } from '../ui';
import { Diagram } from './Diagram';
import { fly } from './fly';
import { Markdown, type Moves } from './Markdown';
import { captionOf, type Spot } from './messages';
import { movesOf, printedOf } from './printed';
import { SaidMove } from './SaidMove';

/** The diagram, as something to press: it flies to the board. */
export function Print({ spot, onShow }: { readonly spot: Spot; readonly onShow: () => void }) {
  return (
    <button
      type="button"
      className="spot"
      aria-label="Show this position"
      data-tip="Show it on the board"
      onClick={({ currentTarget }) => fly(currentTarget.querySelector('svg')!, onShow)}
    >
      <Diagram of={printedOf(spot)} />
    </button>
  );
}

export function Plate({ event, moves, onShow, onMove, onPlay }: {
  readonly event: BoardEvent;
  /** What the words beside it can be about. */
  readonly moves: Moves;
  readonly onShow: () => void;
  /** Goes to the position after so many of its moves. */
  readonly onMove: (at: number) => void;
  /** Lets the coach play it on the board once more. */
  readonly onPlay: () => void;
}) {
  const line = event.kind === 'find_move' ? [] : movesOf(event);
  return (
    <div className="plate" role="group" aria-label="A position">
      <Print spot={{ kind: 'event', event }} onShow={onShow} />
      <div className="plate-says">
        <Markdown text={captionOf(event)} moves={moves} />
        {line.length > 0 ? (
          <>
            <p className="plate-line">
              {line.map(({ number, san, at, fen, last }) => (
                // The spaces are for whoever copies them. A number stays with its move at the end of a line.
                <Fragment key={at}>
                  <span className="plate-move">
                    {number ? <i>{number}</i> : null}
                    <SaidMove number="" san={san} fen={fen} last={last} onPress={() => onMove(at)} />
                  </span>{' '}
                </Fragment>
              ))}
            </p>
            <Btn look="pen" low icon="play" onClick={onPlay}>Play it</Btn>
          </>
        ) : null}
      </div>
    </div>
  );
}
