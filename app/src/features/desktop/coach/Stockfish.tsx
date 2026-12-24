// What Stockfish thinks of the position, on the scoresheet: a number with its best lines for who reads numbers, and words for
// everybody else. Where it is kept from the player, or there is a fact to say instead, that stands here.
import { useSyncExternalStore } from 'react';

import type { Move } from '@/api/types';

import { evaluationFor, useAppearance } from '../appearance';
import { lasting } from '../board/onShow';
import { pliesOf } from '../board/plies';
import { useAiGame, useFailed, useGone, usePlayer, useReview } from '../drive/data';
import { useEvaluation } from '../drive/useEvaluation';
import { engine, useIsDown } from '../engine/engine';
import { evaluationNumber, evaluationWords, sayMove } from '../format';
import { usePick } from '../store/pick';
import { conceals, isPicture, NO_STOCKFISH, stripOf, type Fact } from '../store/status';
import { useBoard } from '../store/workspace';
import { Btn, Notation } from '../ui';

const startAgain = () => engine.retry();

export function Stockfish() {
  const board = useBoard();
  const library = usePick((space) => space.library);
  const review = useReview(board).data;
  const ai = useAiGame(board).data;
  const down = useIsDown();
  const { right } = stripOf(board, { review, ai, gone: useGone(board), failed: useFailed(board), down, left: library === 'lessons' });
  const shown = evaluationFor(useAppearance(), usePlayer().data?.level.name ?? null);
  if (right === null) return <div className="stockfish" />;
  if (right !== 'engine') return <div className="stockfish"><Says fact={right} />{right === NO_STOCKFISH ? <Again /> : null}</div>;
  // Somebody who is not told in numbers has a lesson to follow, and no use for who mates in 9.
  if (shown === 'off' || conceals(board) || isPicture(board, library) || (shown === 'words' && board.subject.kind === 'walk')) return <div className="stockfish" />;
  return <Evaluated numbers={shown === 'numbers'} />;
}

const Again = () => <Btn look="quiet" onClick={startAgain}>Try again</Btn>;

function Evaluated({ numbers }: { readonly numbers: boolean }) {
  const { cp, fen, lines, depth, status } = useEvaluation();
  const { lines: wanted } = useAppearance();
  if (cp === null) return <div className="stockfish">{status === 'failed' ? <><p>{NO_STOCKFISH.says}</p><Again /></> : null}</div>;
  if (!numbers) return <div className="stockfish"><p>{evaluationWords(cp)}</p></div>;
  const deep = depth === null ? null : `depth ${depth}`;
  // How deep it looked is for who asks, by resting on it, and for who cannot see how long it has thought.
  return (
    <div className="stockfish" data-tip={deep ? `Stockfish, ${deep}` : undefined}>
      <header>
        <span>Stockfish</span>
        <b>{evaluationNumber(cp)}</b>
        {deep ? <span className="sr-only">{deep}</span> : null}
      </header>
      {/* As many as were asked for have their place, so that the moves over them stay where they are. */}
      {Array.from({ length: wanted }, (_, index) => (
        <p key={index} className="best">{lines[index] ? <Best fen={fen} moves={lines[index].moves} number={wanted > 1 ? evaluationNumber(lines[index].cp) : null} /> : null}</p>
      ))}
    </div>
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

function often(tick: () => void) {
  const timer = setInterval(tick, 250);
  return () => clearInterval(timer);
}
const never = () => () => undefined;

/** A fact in words, with how long it has been going on. */
function Says({ fact }: { readonly fact: Fact }) {
  const since = fact.since ? Date.parse(fact.since) : null;
  const seconds = () => (since === null ? 0 : Math.max(0, Math.floor((Date.now() - since) / 1000)));
  const lasts = useSyncExternalStore(since === null ? never : often, seconds, seconds);
  const says = lasting(fact.says, lasts);
  return <p>{`${says[0]!.toUpperCase()}${says.slice(1)}`}</p>;
}
