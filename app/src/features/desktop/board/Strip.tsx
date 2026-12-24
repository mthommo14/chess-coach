import type { ReactNode } from 'react';

import type { Color, Move } from '@/api/types';

import type { Evaluation as Shown } from '../appearance';
import type { Evaluation } from '../drive/evaluation';
import { evaluationNumber, evaluationWords, sayMove } from '../format';
import { NO_STOCKFISH } from '../store/status';
import { Btn, Notation, Sign, SideSquare } from '../ui';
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
export function Strip({ who, fact, place = null, evaluation, shown, over = false, clocks = null, onAgain = null }: {
  readonly who: Who | null;
  /** Said at the right in place of Stockfish. */
  readonly fact: string | null;
  /** Said in place of the fact on a phone, which has no row of puzzles. Empty where only the room for it is wanted. */
  readonly place?: string | null;
  /** Null where it is kept from the player, or has nothing to say. */
  readonly evaluation: Evaluation | null;
  readonly shown: Shown;
  /** Stockfish's lines stand over the strip, each on a line of its own. */
  readonly over?: boolean;
  /** The time of both sides, in place of everything else at the right. */
  readonly clocks?: ReactNode;
  /** Starts Stockfish once more, where what stands at the right says that it did not start. */
  readonly onAgain?: (() => void) | null;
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
      {clocks ?? (fact !== null ? <span className="engine fact">{fact}</span> : evaluation && shown !== 'off' ? <Engine evaluation={evaluation} shown={shown} over={over} /> : null)}
      {onAgain ? <Btn look="quiet" onClick={onAgain}>Try again</Btn> : null}
    </div>
  );
}

/** What Stockfish thinks, and for who reads numbers how deep it looked and its best line, unless that stands over it. */
function Engine({ evaluation, shown, over }: { readonly evaluation: Evaluation; readonly shown: 'numbers' | 'words'; readonly over: boolean }) {
  const { cp, fen, lines, depth, status } = evaluation;
  if (cp === null) return status === 'failed' ? <span className="engine fact">{NO_STOCKFISH.says}</span> : null;
  if (shown === 'words') return <span className="engine fact">{evaluationWords(cp)}</span>;
  // How deep it looked is for who asks, by resting on it, and for who cannot see how long it has thought.
  const deep = depth === null ? null : `depth ${depth}`;
  const tip = deep ? `Stockfish, ${deep}` : undefined;
  if (over && lines.length > 0) return <span className="engine fact" data-tip={tip}>Stockfish</span>;
  const best = lines[0]?.moves ?? [];
  return (
    <span className="engine" data-tip={tip}>
      <span className="sr-only">{`Stockfish: ${evaluationNumber(cp)}${deep ? `, ${deep}` : ''}${best.length > 0 ? `. Best line: ${spoken(best)}` : ''}`}</span>
      <b aria-hidden>{evaluationNumber(cp)}</b>
      <Plies fen={fen} moves={best} />
    </span>
  );
}

const spoken = (moves: readonly Move[]): string => moves.map((move) => sayMove(move.san)).join(', ');

/** Stockfish's lines with their scores, the best first. The place is kept for them while there are none. */
export function Lines({ evaluation }: { readonly evaluation: Evaluation | null }) {
  return (
    <div className="lines">
      {evaluation?.lines.map(({ cp, moves }, index) => (
        <p key={index}>
          <span className="sr-only">{`${evaluationNumber(cp)}: ${spoken(moves)}`}</span>
          <b aria-hidden>{evaluationNumber(cp)}</b>
          <Plies fen={evaluation.fen} moves={moves} />
        </p>
      ))}
    </div>
  );
}

/** The moves of a line, as many whole ones as fit. */
function Plies({ fen, moves }: { readonly fen: string; readonly moves: readonly Move[] }) {
  const plies = pliesOf({ start: fen, moves: moves.map((move) => ({ ...move, by: 'engine' as const, fen: '', note: null })) });
  return plies.map((ply) => (
    <span key={ply.at} className="next" aria-hidden>
      {ply.number ? <span className="num">{ply.number}</span> : null}
      <Notation san={ply.san} />
    </span>
  ));
}
