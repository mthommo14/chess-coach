import type { ReactNode } from 'react';

import type { Color } from '@/api/types';

import type { Evaluation as Shown } from '../appearance';
import type { Evaluation } from '../drive/evaluation';
import { evaluationNumber, evaluationWords, sayMove } from '../format';
import { Notation, Sign, SideSquare } from '../ui';
import { pliesOf } from './plies';

/** What stands over the board at the left: who or what it is about. */
export interface Who {
  readonly text: string;
  /** The square of a side's colour before it. */
  readonly side?: Color | null;
  /** The coach's sign before it. */
  readonly sign?: boolean;
}

/** One line over the board: who or what it is about, and at the right Stockfish or a fact. */
export function Strip({ who, fact, place = null, evaluation, shown, clocks = null }: {
  readonly who: Who | null;
  /** Said at the right in place of Stockfish. */
  readonly fact: string | null;
  /** Said in place of the fact on a phone, which has no row of puzzles. */
  readonly place?: string | null;
  /** Null where it is kept from the player, or has nothing to say. */
  readonly evaluation: Evaluation | null;
  readonly shown: Shown;
  /** The time of both sides, in place of everything else at the right. */
  readonly clocks?: ReactNode;
}) {
  return (
    <div className="above">
      {who ? (
        <span className="who">
          {who.sign ? <Sign size={16} /> : who.side ? <SideSquare color={who.side} /> : null}
          <span className="clip">{who.text}</span>
        </span>
      ) : null}
      {place !== null ? <span className="engine fact place">{place}</span> : null}
      {clocks ?? (fact !== null ? <span className="engine fact">{fact}</span> : evaluation && shown !== 'off' ? <Engine evaluation={evaluation} shown={shown} /> : null)}
    </div>
  );
}

/** What Stockfish thinks, and for who reads numbers its best line, as many whole moves as fit. */
function Engine({ evaluation, shown }: { readonly evaluation: Evaluation; readonly shown: 'numbers' | 'words' }) {
  const { cp, fen, lines, status } = evaluation;
  if (cp === null) return status === 'failed' ? <span className="engine fact">Stockfish did not start</span> : null;
  if (shown === 'words') return <span className="engine fact">{evaluationWords(cp)}</span>;
  const best = lines[0]?.moves ?? [];
  const plies = pliesOf({ start: fen, moves: best.map((move) => ({ ...move, by: 'engine' as const, fen: '', note: null })) });
  return (
    <span className="engine">
      <span className="sr-only">{`Stockfish: ${evaluationNumber(cp)}${best.length > 0 ? `. Best line: ${best.map((move) => sayMove(move.san)).join(', ')}` : ''}`}</span>
      <b aria-hidden>{evaluationNumber(cp)}</b>
      {plies.map((ply) => (
        <span key={ply.at} className="next" aria-hidden>
          {ply.number ? <span className="num">{ply.number}</span> : null}
          <Notation san={ply.san} />
        </span>
      ))}
    </span>
  );
}
