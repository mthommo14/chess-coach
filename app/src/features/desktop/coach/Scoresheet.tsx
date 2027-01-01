// What the board is about, on the yellow copy: the two sides with what they took and their clocks, the moves between them,
// what Stockfish thinks, and how the game went. For a set of puzzles it has their list, and for a lesson its parts.
import { useState } from 'react';

import type { AiGame, GameReview } from '@/api/types';

import { hasSides, queensAreOff } from '../board/sides';
import { SideLine } from '../board/SideLine';
import { gradesFor, sentenceFor } from '../board/plies';
import { Chapters, Graph, Tally } from '../board/Slot';
import { chaptersOf, courseOfAiGame, courseOfGame, courseOfPlay, hasCourse, slotOf, tallyOf, tallyToCome } from '../board/slots';
import { useAppearance } from '../appearance';
import { goPart, goTo, openPuzzleAt, stepTo } from '../drive/actions';
import { useAiGame, useReview } from '../drive/data';
import { scoresOf, startScore, wasPlayed } from '../drive/evaluation';
import { useEngine } from '../engine/engine';
import { gradeOf, type Grade } from '../reviewModel';
import { shownFen } from '../store/line';
import { other, type Board } from '../store/model';
import { movesBefore } from '../store/soFar';
import { useBoard } from '../store/workspace';
import { branchOf, placeInOwn } from './branch';
import { MoveRows } from './MoveRows';
import { Stockfish } from './Stockfish';

export function Scoresheet() {
  const board = useBoard();
  const { data: review } = useReview(board);
  const { data: ai } = useAiGame(board);
  const over = wasPlayed(board);
  const slot = slotOf(board, over);
  const sides = hasSides(board);
  const course = slot === 'graph' && hasCourse(board, review);
  // Whether the graph came in front of the player, and was not there already when the board came: the game ended, or
  // Stockfish began to look at it.
  const [seen, setSeen] = useState({ id: board.id, course, ended: false });
  if (seen.id !== board.id || seen.course !== course) setSeen({ id: board.id, course, ended: course && seen.id === board.id });
  return (
    <div className={`score-in${over ? ' finished' : ''}${seen.ended ? ' ended' : ''}${movesBefore(board) > 0 ? ' from-game' : ''}`}>
      {slot === 'tally' || slot === 'chapters' ? <About board={board} /> : null}
      {sides ? <SideLine side={other(board.orientation)} /> : null}
      <Moves board={board} review={review} ai={ai} />
      {sides ? <SideLine side={board.orientation} /> : null}
      <Stockfish />
      {course ? <Course board={board} review={review} ai={ai} /> : null}
    </div>
  );
}

function Moves({ board, review, ai }: { readonly board: Board; readonly review: GameReview | null; readonly ai: AiGame | null }) {
  const labels = (ai?.moves ?? []).map((move): Grade | null => (move.label ? gradeOf({ label: move.label, mark: null }) : null));
  const line = { ...board.line, ...placeInOwn(board) };
  return <MoveRows line={line} branch={branchOf(board)} gradeAt={gradesFor({ ...board, trial: null, show: null }, review, labels)} tried={gradesFor(board, review, labels)} sentence={sentenceFor(board)} onGo={goTo} onTried={stepTo} />;
}

/** The puzzles of a set, or the parts of a lesson. */
function About({ board }: { readonly board: Board }) {
  const { subject } = board;
  if (subject.kind === 'walk') return <div className="about-it">{subject.walk ? <Chapters chapters={chaptersOf(subject.walk)} onGo={goPart} /> : null}</div>;
  if (subject.kind !== 'puzzles') return null;
  const { session, count, resume } = subject;
  // It goes with the question and keeps its place until the next one, so that nothing moves while somebody looks back.
  const question = session?.puzzle?.puzzle.fen;
  // A set that is read again has its rows before it is here, so that nothing under them moves. Of one that was only named,
  // and of a practice without an end, nobody knows how many there are.
  return session || count > 0 ? <Tally {...(session ? tallyOf(session) : tallyToCome(count, Math.min(resume?.index ?? 0, count - 1)))} onOpen={openPuzzleAt}>{question && queensAreOff(question) ? <span className={queensAreOff(shownFen(board)) ? undefined : 'not-yet'}>Queens are off</span> : null}</Tally> : null;
}

/** Its place is there before the game is, so that nothing moves when that comes. */
function Course({ board, review, ai }: { readonly board: Board; readonly review: GameReview | null; readonly ai: AiGame | null }) {
  const { cursor } = board.line;
  const { kind } = board.subject;
  if (kind === 'ai' || kind === 'play') return <div className="course">{kind === 'play' || ai ? <FoundCourse board={board} ai={ai} /> : null}</div>;
  return <div className="course">{review && review.moves.length > 0 ? <Graph course={courseOfGame(review)} orientation={board.orientation} ply={cursor} onSeek={goTo} /> : null}</div>;
}

/** A game between AIs that goes on has only what Stockfish has found here, and so has one that was just played: its graph draws itself. */
function FoundCourse({ board, ai }: { readonly board: Board; readonly ai: AiGame | null }) {
  const engine = useEngine();
  const { lines } = useAppearance();
  const found = scoresOf(board, engine, lines);
  return <Graph course={ai ? courseOfAiGame(ai, found) : courseOfPlay(board.line, found, startScore(board, engine, lines))} orientation={board.orientation} ply={board.line.cursor} onSeek={goTo} />;
}
