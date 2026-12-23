// What the app itself says in the talk about the board on show, in the coach's voice: the verdict on a game and its
// moments, how a puzzle went, the moves of two AIs, where a lesson waits. It is worked out each time from what the server
// already said, without a model, and nothing of it is kept. Pure.
import type { AiGame, GameReview, Lesson, ReviewMove, TriedMove } from '@/api/types';
import { formatLine } from '@/features/puzzle/moveText';

import { firstSentences, plural, plyName } from '../format';
import { startHere } from '../lessonModel';
import { gradeOf, isBad, momentsOf } from '../reviewModel';
import { fenAt, moveName, nameAt } from '../store/line';
import { turnOf, type Board, type GameSubject, type PuzzlesSubject, type WalkSubject } from '../store/model';
import type { Told } from './messages';

/** What the server knows about the board, as far as it is here. */
export interface Known {
  readonly review: GameReview | null;
  readonly lesson: Lesson | null;
  readonly ai: AiGame | null;
}

/** Names that keep their capital inside a sentence. */
const NAME = /^(?:Stockfish|White|Black|I)\b/;
const lower = (text: string) => (NAME.test(text) ? text : `${text[0]!.toLowerCase()}${text.slice(1)}`);
/** The server's sentences about a move begin with what it does ("Lets them win a knight"), with what it is, or with something else. */
const DOES = /^(?!This |Its |Always )[A-Z][a-z]*s\b/;
const IS = /^(?:An? |The (?:only|right|best) |Checkmate|Stalemate)/;

/** A move and the server's sentence about it as one: "15...Qg5+ lets them win a knight." */
export function aboutMove(name: string, comment: string): string {
  const joint = DOES.test(comment) ? ' ' : IS.test(comment) ? ' is ' : ': ';
  return `${name}${joint}${lower(comment)}`;
}

function aboutBest(move: ReviewMove): string | null {
  if (!move.best || !move.best_comment || !isBad(gradeOf(move))) return null;
  const said = move.best_comment;
  return `${plyName(move.ply, move.best)} was better${DOES.test(said) ? `. It ${lower(said)}` : `: ${lower(said)}`}`;
}

const momentWords = (move: ReviewMove): string => [aboutMove(plyName(move.ply, move.san), move.comment), aboutBest(move)].filter(Boolean).join('\n\n');

function aboutGame(board: Board, subject: GameSubject, review: GameReview | null): readonly Told[] {
  if (!review || !subject.ready) return [];
  if (!review.analysed) return [{ id: 'verdict', spot: null, parts: ['I have not looked at this game yet. Go through it on the board, and ask me about any move.'] }];
  const waiting = new Set(subject.toSee);
  const seen = momentsOf(review).filter((ply) => !waiting.has(ply) && board.line.moves[ply - 1]);
  return [
    ...(review.verdict ? [{ id: 'verdict', spot: null, parts: [review.verdict] }] : []),
    ...seen.map((ply): Told => ({
      id: `move ${ply}`,
      spot: { kind: 'ply', ply, fen: board.line.moves[ply - 1]!.fen, flip: board.side === 'black' },
      parts: [momentWords(review.moves[ply - 1]!)],
    })),
  ];
}

/** Each puzzle that is over, at the position it began with. While one is being solved nothing is said that gives it away. */
function aboutPuzzles({ session }: PuzzlesSubject): readonly Told[] {
  if (!session) return [];
  const { set, progress } = session;
  const over = set.puzzles.flatMap((puzzle, index): Told[] => {
    const result = progress.results[puzzle.id]?.result;
    if (!result || result === 'skipped') return [];
    const words = result === 'solved' ? `**Yes.** ${puzzle.explanation}` : `Here it is. ${formatLine(puzzle.fen, puzzle.solution)}`;
    return [{ id: `puzzle ${index}`, spot: { kind: 'ply', ply: index, fen: puzzle.fen, flip: puzzle.orientation === 'black' }, parts: [words.trim()] }];
  });
  return [...(set.rationale ? [{ id: 'why', spot: null, parts: [set.rationale] }] : []), ...over];
}

/** Where the player's own games leave the opening, when they do it more than once. */
function habitOf(lesson: Lesson): string | null {
  const start = startHere(lesson);
  if (!start) return null;
  const { leave, move } = start;
  const games = lesson.your_record?.games ?? 0;
  const count = games >= leave.games ? `${leave.games} of ${plural(games, 'game')}` : plural(leave.games, 'game');
  return `You played ${moveName(leave.fen, leave.move.san)} in ${count}. The lesson plays ${moveName(leave.fen, move.san)} there.`;
}

function aboutLesson(lesson: Lesson | null): readonly Told[] {
  if (!lesson) return [];
  return [{ id: 'intro', spot: null, parts: [[firstSentences(lesson.intro, 2), habitOf(lesson)].filter(Boolean).join('\n\n')] }];
}

function aboutAiGame(board: Board, game: AiGame | null): readonly Told[] {
  if (!game) return [];
  const { start, moves } = board.line;
  return game.moves.flatMap((move, index): Told[] => {
    const after = moves[index];
    if (!after) return [];
    const before = index === 0 ? start : moves[index - 1]!.fen;
    const color = turnOf(before);
    return [{
      id: `move ${index + 1}`,
      spot: { kind: 'ply', ply: index + 1, fen: after.fen, flip: false },
      speaker: { color, name: game[color].name, seconds: move.seconds },
      parts: [`${moveName(before, move.san)} ${move.said}`.trim()],
      note: move.refused.length > 0 ? `Tried ${move.refused.join(' and ')} first, which is not allowed.` : null,
    }];
  });
}

/** What is said about the board, in the order of the game or the set. */
export function toldOf(board: Board, { review, lesson, ai }: Known): readonly Told[] {
  switch (board.subject.kind) {
    case 'game': return aboutGame(board, board.subject, review);
    case 'puzzles': return aboutPuzzles(board.subject);
    case 'lesson': return aboutLesson(lesson);
    case 'ai': return aboutAiGame(board, ai);
    // A lesson on the board speaks in the conversation itself, step by step.
    case 'walk': case 'play': case 'note': return [];
  }
}

// ---------- the last words ----------

const waitsAt = (board: Board, { walk }: WalkSubject): string | null => {
  if (walk?.status !== 'paused') return null;
  const [, turn, , , , number] = fenAt(board.line).split(' ');
  // A position counts its next move, and the last one is the one they are at.
  return `We are at move ${Math.max(1, Number(number) - (turn === 'w' ? 1 : 0))}. Go on when you like.`;
};

const judgedWords = ({ san, comment, played }: TriedMove, ply: number): string => `${aboutMove(plyName(ply, san), comment)}${played ? ' That is what was played in the game.' : ''}`;

/** How it stands now, after everything else that was said. It goes when it is no longer so. */
export function standsOf(board: Board, known: Known): Told | null {
  const { subject, trial } = board;
  const row = (words: string | null): Told | null => (words ? { id: 'stands', spot: null, parts: [words] } : null);
  switch (subject.kind) {
    case 'walk': return row(waitsAt(board, subject));
    case 'game': return row(trial?.judged && trial.retryOf !== null ? judgedWords(trial.judged, trial.retryOf) : null);
    case 'puzzles': return row(scoreOf(subject));
    case 'ai': return row(endOfAiGame(board, known.ai));
    case 'play': case 'lesson': case 'note': return null;
  }
}

/** Once the set is over: "7 of 10 the first time." and what happens with the others. */
function scoreOf({ session }: PuzzlesSubject): string | null {
  const all = session?.set.puzzles.length ?? 0;
  if (!session || all === 0 || session.index < all) return null;
  const right = session.set.puzzles.filter(({ id }) => session.progress.results[id]?.firstTry).length;
  if (right === all) return all === 1 ? 'The first time.' : `All ${all} the first time.`;
  const missed = all - right;
  return `${right} of ${all} the first time. ${missed === 1 ? 'The one that got away comes' : `The ${missed} that got away come`} back another day.`;
}

function endOfAiGame(board: Board, game: AiGame | null): string | null {
  if (game?.status !== 'done') return null;
  const how = game.ended_by ? `: ${game.ended_by}` : '';
  if (game.result === '1/2-1/2') return `A draw${how}.`;
  const winner = game.result === '1-0' ? game.white : game.result === '0-1' ? game.black : null;
  if (!winner) return `The game stopped before anybody won${how}.`;
  const turned = game.turning_ply === null ? null : nameAt(board.line, game.turning_ply);
  return `${winner.name} won${how}.${turned ? ` It turned on ${turned}.` : ''}`;
}
