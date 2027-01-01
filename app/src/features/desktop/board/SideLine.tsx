// One side of the game on the board: its colour and name, its clock, what it has taken and by how much it is ahead. It
// stands on the scoresheet, and over and under the board where that is put away.
import type { CSSProperties } from 'react';

import type { Color } from '@/api/types';

import { useAppearance } from '../appearance';
import { useAiGame, useReview } from '../drive/data';
import { shownFen } from '../store/line';
import { colorName } from '../store/model';
import { isGame, playFen } from '../store/play';
import { useBoard } from '../store/workspace';
import { SideSquare } from '../ui';
import { pieceUrl } from './pieces';
import { Time } from './play/Clocks';
import { aheadBy, namesOf, takenBy, takenSince, takenWords } from './sides';

export function SideLine({ side }: { readonly side: Color }) {
  const board = useBoard();
  const { data: review } = useReview(board);
  const { data: ai } = useAiGame(board);
  const { subject } = board;
  // At which step Stockfish plays has no room on a narrow scoresheet, and is said by the coach as well.
  const [name, step] = namesOf(board, { review, ai })[side].split(/(?=, step \d+$)/);
  const clock = subject.kind === 'play' && isGame(board) ? subject.clock : null;
  return (
    <div className="side-line">
      <SideSquare color={side} named={name !== colorName(side)} />
      <b className="clip">{name}{step ? <span className="at-step">{step}</span> : null}</b>
      {clock ? <Time clock={clock} side={side} fen={playFen(board)} /> : null}
      <Taken side={side} start={takenSince(board)} now={shownFen(board)} />
    </div>
  );
}

function Taken({ side, start, now }: { readonly side: Color; readonly start: string; readonly now: string }) {
  const { pieces } = useAppearance();
  const taken = takenBy(side, start, now);
  const ahead = aheadBy(side, now);
  const words = takenWords(taken, ahead);
  const kinds = new Set(taken).size;
  return (
    <>
      <span className="taken" style={{ '--kinds': kinds, '--more': Math.max(1, taken.length - kinds) } as CSSProperties} aria-hidden>
        {taken.map((code, index) => (
          <img key={`${index}${code}`} className={index > 0 && taken[index - 1] !== code ? 'next-kind' : undefined} src={pieceUrl(pieces, code)} alt="" draggable={false} />
        ))}
      </span>
      <span className="ahead" aria-hidden>{ahead > 0 ? `+${ahead}` : ''}</span>
      {words ? <span className="sr-only">{words}</span> : null}
    </>
  );
}
