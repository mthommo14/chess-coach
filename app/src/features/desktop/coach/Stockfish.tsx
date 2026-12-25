// What Stockfish thinks of the position, on the scoresheet: the chance of the side that is ahead, and its best lines. Where
// those are kept from the player, or there is a fact to say instead, that stands here.
import type { CSSProperties, ReactNode } from 'react';

import type { Move } from '@/api/types';

import { useAppearance } from '../appearance';
import { lasting } from '../board/onShow';
import { pliesOf } from '../board/plies';
import { useAiGame, useFailed, useGone, useReview } from '../drive/data';
import { useEvaluation } from '../drive/useEvaluation';
import { engine, useIsDown } from '../engine/engine';
import { chanceOf, chanceWords, mateIn, sayMove, upperFirst } from '../format';
import { usePick } from '../store/pick';
import { conceals, isKeptBack, isPicture, NO_STOCKFISH, stripOf, type Fact } from '../store/status';
import { useBoard } from '../store/workspace';
import { Btn, Notation } from '../ui';
import { useSeconds } from './seconds';

const startAgain = () => engine.retry();

export function Stockfish() {
  const board = useBoard();
  const library = usePick((space) => space.library);
  const review = useReview(board).data;
  const ai = useAiGame(board).data;
  const down = useIsDown();
  const { right } = stripOf(board, { review, ai, gone: useGone(board), failed: useFailed(board), down, left: library === 'lessons' });
  const { engine: on } = useAppearance();
  if (right === null || (right !== 'engine' && !on && isKeptBack(right))) return <Foot />;
  if (right !== 'engine') return <Foot><Says fact={right} />{right === NO_STOCKFISH ? <Again /> : null}</Foot>;
  if (!on || conceals(board) || isPicture(board, library)) return <Foot />;
  return <Evaluated />;
}

/** Its place, which is there for as many lines as were asked for whether there is anything to say or not. */
function Foot({ tip, children }: { readonly tip?: string; readonly children?: ReactNode }) {
  const { lines } = useAppearance();
  return <div className="stockfish" style={{ '--lines': lines } as CSSProperties} data-tip={tip}>{children}</div>;
}

const Again = () => <Btn look="quiet" onClick={startAgain}>Try again</Btn>;

/** The chance in a line, of the side that is ahead now, so that the lines can be told apart by one number. */
function chanceIn(line: number, now: number): string {
  const mate = mateIn(line);
  if (mate !== null) return `Mate in ${Math.abs(mate)}`;
  return `${now < 0 ? chanceOf(line).black : chanceOf(line).white}%`;
}

function Evaluated() {
  const { cp, fen, lines, depth, status } = useEvaluation();
  const { lines: wanted } = useAppearance();
  if (status === 'failed') return <Foot><p>{NO_STOCKFISH.says}</p><Again /></Foot>;
  if (cp === null) return <Foot />;
  const deep = depth === null ? null : `depth ${depth}`;
  // How deep it looked is for who asks, by resting on it, and for who cannot see how long it has thought.
  return (
    <Foot tip={deep ? `Stockfish, ${deep}` : undefined}>
      <header>
        <span>Stockfish</span>
        <b>{chanceWords(cp)}</b>
        {deep ? <span className="sr-only">{deep}</span> : null}
      </header>
      {lines.slice(0, wanted).map((line, index) => (
        <p key={index} className="best"><Best fen={fen} moves={line.moves} number={wanted > 1 ? chanceIn(line.cp, cp) : null} /></p>
      ))}
    </Foot>
  );
}

/** The moves of a line, as many whole ones as fit. */
function Best({ fen, moves, number }: { readonly fen: string; readonly moves: readonly Move[]; readonly number: string | null }) {
  const plies = pliesOf({ start: fen, moves: moves.map((move) => ({ ...move, by: 'engine' as const, fen: '', note: null })) });
  return (
    <>
      <span className="sr-only">{`${number ? `${number}: ` : 'Best line: '}${moves.map((move) => sayMove(move.san)).join(', ')}`}</span>
      {number ? <b aria-hidden>{number}</b> : null}
      {plies.map((ply) => (
        <span key={ply.at} className="next" aria-hidden>
          {ply.number ? <span className="num">{ply.number}</span> : null}
          <Notation san={ply.san} />
        </span>
      ))}
    </>
  );
}

/** A fact in words, with how long it has been going on. */
function Says({ fact }: { readonly fact: Fact }) {
  return <p>{upperFirst(lasting(fact.says, useSeconds(fact.since)))}</p>;
}
