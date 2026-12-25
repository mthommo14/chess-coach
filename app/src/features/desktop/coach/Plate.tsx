// Where the coach shows something, a printed diagram stands in the words, as in a chess book. A demonstration is a plate of
// its own: the diagram, what it shows, and its moves. A moment of a game is a smaller one at the side of what is said of it.
import { Fragment } from 'react';

import type { BoardEvent } from '@/api/types';

import { Btn } from '../ui';
import { Diagram } from './Diagram';
import { fly } from './fly';
import { Markdown, type Moves } from './Markdown';
import { captionOf } from './messages';
import { movesOf, printedOf, type Printed } from './printed';
import { SaidMove } from './SaidMove';

/** The diagram, as something to press: it flies to the board. */
export function Print({ of, onShow }: { readonly of: Printed; readonly onShow: () => void }) {
  return (
    <button
      type="button"
      className="print-press"
      aria-label="Show this position"
      data-tip="Show it on the board"
      onClick={({ currentTarget }) => fly(currentTarget.querySelector('svg')!, onShow)}
    >
      <Diagram of={of} />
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
  /** Lets the coach play it on the board once more, or ask its question again. */
  readonly onPlay: () => void;
}) {
  const asks = event.kind === 'find_move';
  const line = asks ? [] : movesOf(event);
  return (
    <div className="plate" role="group" aria-label="A position">
      <Print of={printedOf({ kind: 'event', event })} onShow={onShow} />
      <div className="plate-says">
        <Markdown text={captionOf(event)} moves={moves} />
        {line.length > 0 ? (
          <p className="plate-line">
            {line.map(({ number, san, at, fen, last }) => (
              // The spaces are for whoever copies them. A number stays with its move at the end of a line.
              <Fragment key={at}>
                <span className="plate-move" data-tip={event.moves[at - 1]!.note ?? undefined}>
                  {number ? <i>{number}</i> : null}
                  <SaidMove number="" san={san} fen={fen} last={last} onPress={() => onMove(at)} />
                </span>{' '}
              </Fragment>
            ))}
          </p>
        ) : null}
        {line.length > 0 || asks ? <Btn look="pen" low icon={asks ? 'board' : 'play'} onClick={onPlay}>{asks ? 'Try it' : 'Play it'}</Btn> : null}
      </div>
    </div>
  );
}
