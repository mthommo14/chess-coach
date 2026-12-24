// What the page of AI games says, worked out from the games as the server has them. Pure.
import type { AiGame, AiGameRow, AiPlayers, Color } from '@/api/types';

import { called, endingWords, leading, outcomeOf, pauseWords } from '../../aiModel';
import { evaluationWords, plural } from '../../format';
import { aiSide, aiTitle } from '../../store/subjects';

const isClaude = (id: string) => id.startsWith('claude-');

/** A game that is not over. */
export const isOpen = ({ status }: Pick<AiGameRow, 'status'>): boolean => status !== 'done';

const FIRST = ['playing', 'your_move', 'paused', 'reviewing', 'done'] as const;

/** The game the page is about: the one that is being played, or else the one that waits. Null when all are over. */
export const leadGame = <Game extends Pick<AiGameRow, 'status'>>(games: readonly Game[]): Game | null =>
  games.filter(isOpen).sort((a, b) => FIRST.indexOf(a.status) - FIRST.indexOf(b.status))[0] ?? null;

type Known = Pick<AiGameRow, 'white' | 'black' | 'status' | 'pause' | 'result' | 'reviewed' | 'plies'>;

export interface Lead {
  readonly lead: string;
  readonly about: string;
}

const moveCount = (plies: number) => Math.ceil(plies / 2);

/** What Stockfish thinks of it, by name: "Opus 5.6 is winning." */
function standing(game: Known, cp: number): string {
  const words = evaluationWords(cp);
  if (words === 'Level') return `It is level after ${plural(moveCount(game.plies), 'move')}.`;
  return `${words.replace(/^White/, called(game, 'white')).replace(/^Black/, called(game, 'black'))}.`;
}

/** Who cannot see what Stockfish thinks. */
function blind({ white, black }: Known): string {
  const models = [white, black].filter(({ id }) => isClaude(id));
  if (models.length === 0) return '';
  return `${models.length === 2 ? 'They' : models[0]!.name} cannot see ${models.length === 2 ? 'Stockfish' : 'the evaluation'}. You can.`;
}

/** The first sentence about a game that is not over. `cp` is Stockfish's opinion, where there is one and the player may see it. */
export function leadOf(game: Known, cp: number | null): Lead {
  const { status, plies } = game;
  const side = aiSide(game);
  const itself = game.white.id === game.black.id;
  const at = plies === 0 ? 'Nobody has moved yet' : `Move ${moveCount(plies)}`;
  switch (status) {
    case 'your_move':
    case 'playing': {
      if (side) return { lead: status === 'your_move' ? 'It is your move.' : `${called(game, side === 'white' ? 'black' : 'white')} is thinking.`, about: `${at}. You have ${side === 'white' ? 'White' : 'Black'}.` };
      if (cp === null || plies === 0) return { lead: `${leading(game.white.name)} is playing ${itself ? 'itself' : game.black.name}.`, about: [`${at}.`, blind(game)].filter(Boolean).join(' ') };
      const words = standing(game, cp);
      const against = words.startsWith('It is level') ? `${aiTitle(game)}.` : itself ? `${at}. ${aiTitle(game)}.` : `${at} against ${(words.startsWith(called(game, 'black')) ? game.white : game.black).name}.`;
      return { lead: words, about: [against, blind(game)].filter(Boolean).join(' ') };
    }
    case 'paused':
      return { lead: plies === 0 ? 'A game has yet to begin.' : `A game waits at move ${moveCount(plies)}.`, about: `${aiTitle(game)}. ${pauseWords(game.pause)}` };
    case 'reviewing':
    case 'done':
      return { lead: `${outcomeOf(game) ?? `${aiTitle(game)} has ended`}.`, about: `Stockfish is looking at the moves, ${game.reviewed} of ${plies}.` };
  }
}

/** With no game going on: what became of the last one. */
export function lastWords(game: Pick<AiGameRow, 'white' | 'black' | 'result' | 'turning_move'> | undefined): string {
  const outcome = game && outcomeOf(game);
  if (!outcome) return 'Claude models, Stockfish, or you. A Claude model says why it plays each move.';
  return `Last time ${outcome.replace(/^You\b/, 'you')}.${game.turning_move ? ` It turned on ${game.turning_move}.` : ''}`;
}

/** A game that is over, as a row. Stockfish may still be looking at it. */
export function finishedRow(game: Pick<AiGameRow, 'status' | 'white' | 'black' | 'result' | 'ended_by' | 'turning_move' | 'plies'>): { readonly title: string; readonly detail: string } {
  const how = endingWords(game);
  const moves = plural(moveCount(game.plies), 'move');
  return {
    title: outcomeOf(game) ?? aiTitle(game),
    detail: [how && `${how}.`, game.status === 'reviewing' ? `${moves}, and Stockfish is looking at them.` : `${moves}${game.turning_move ? `, and it turned on ${game.turning_move}` : ''}.`].filter(Boolean).join(' '),
  };
}

/** Under the board, about a game that is over: "Checkmate. 34 moves, ... Accuracy: 92 for White, 95 for Black." */
export function overWords(game: Parameters<typeof finishedRow>[0]): string {
  const { white, black } = game;
  const known = white.accuracy !== null && black.accuracy !== null ? ` Accuracy: ${Math.round(white.accuracy)} for White, ${Math.round(black.accuracy)} for Black.` : '';
  return `${finishedRow(game).detail}${known}`;
}

// ---------- who leads ----------

export interface Standing {
  readonly id: string;
  readonly name: string;
  readonly games: number;
  readonly won: number;
  readonly drew: number;
  readonly lost: number;
  /** One for a win and a half for a draw. */
  readonly points: number;
  /** The average of its games that Stockfish has looked at. */
  readonly accuracy: number | null;
}

/** Everybody who has finished a game against somebody else, the most points first. */
export function standingsOf(games: readonly Pick<AiGameRow, 'white' | 'black' | 'result'>[]): readonly Standing[] {
  const all = new Map<string, { name: string; won: number; drew: number; lost: number; marks: number[] }>();
  for (const { white, black, result } of games) {
    if (white.id === black.id || !(result === '1-0' || result === '0-1' || result === '1/2-1/2')) continue;
    for (const [side, wins] of [[white, '1-0'], [black, '0-1']] as const) {
      const one = all.get(side.id) ?? { name: side.name, won: 0, drew: 0, lost: 0, marks: [] };
      one[result === wins ? 'won' : result === '1/2-1/2' ? 'drew' : 'lost'] += 1;
      if (side.accuracy !== null) one.marks.push(side.accuracy);
      all.set(side.id, one);
    }
  }
  return [...all]
    .map(([id, { marks, ...one }]) => ({ id, ...one, games: one.won + one.drew + one.lost, points: one.won + one.drew / 2, accuracy: marks.length > 0 ? marks.reduce((sum, mark) => sum + mark, 0) / marks.length : null }))
    .sort((a, b) => b.points - a.points || a.games - b.games || a.name.localeCompare(b.name));
}

/** "2", and "2½" with a draw. */
export const pointsText = (points: number): string => (points % 1 === 0 ? String(points) : `${points < 1 ? '' : Math.floor(points)}½`);

/** So many games each before a table says anything about who is stronger. */
const ENOUGH = 20;
export const standingWords = (standings: readonly Pick<Standing, 'games'>[]): string =>
  standings.every(({ games }) => games >= ENOUGH) ? 'A point for a win and a half for a draw.' : 'A point for a win and a half for a draw. So few games do not show who is stronger.';

// ---------- the one that goes on ----------

/** The last move of each side with its reason, the side that is to move first. */
export function sidesNow({ moves, white, black, start_fen: start, thinking }: Pick<AiGame, 'moves' | 'white' | 'black' | 'start_fen' | 'thinking'>) {
  const first: Color = start.split(' ')[1] === 'b' ? 'black' : 'white';
  const number = Number(start.split(' ')[5] ?? 1);
  const moverAt = (index: number): Color => ((index % 2 === 0) === (first === 'white') ? 'white' : 'black');
  const line = (color: Color) => {
    const index = moves.findLastIndex((_, at) => moverAt(at) === color);
    const move = moves[index];
    const full = number + Math.floor((index + (first === 'black' ? 1 : 0)) / 2);
    const { id, name } = color === 'white' ? white : black;
    return {
      color,
      name,
      /** Whether it says why it plays a move. */
      talks: isClaude(id),
      since: thinking?.color === color ? thinking.since : null,
      last: move ? { number: `${full}${color === 'white' ? '.' : '...'}`, san: move.san, said: move.said, seconds: move.seconds } : null,
    };
  };
  // As they sit at the board that is seen from White's side.
  return [line('black'), line('white')] as const;
}

/** "0:23" */
export const sinceText = (since: string, now: number): string => {
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
/** How long a move took: "at once", "19 s". */
export const tookText = (seconds: number | null): string | null => (seconds === null ? null : seconds < 1 ? 'at once' : seconds < 60 ? `${Math.round(seconds)} s` : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`);

/** One that waits, as a row. */
export const openRow = (game: Pick<AiGameRow, 'white' | 'black' | 'status' | 'plies'>): { readonly title: string; readonly detail: string; readonly end: string } => ({
  title: aiTitle(game),
  detail: game.plies === 0 ? 'Not begun' : `At move ${moveCount(game.plies)}`,
  end: { playing: 'Live', your_move: 'Your move', paused: 'Paused', reviewing: '', done: '' }[game.status],
});

// ---------- starting one ----------

export type Player = AiPlayers['players'][number];

export interface Sides {
  readonly white: string;
  readonly black: string;
}

/** Another player for a side. Nobody can have both, so the other side then gets who was here. */
export function choose(sides: Sides, color: keyof Sides, id: string): Sides {
  const next = { ...sides, [color]: id };
  return next.white === 'you' && next.black === 'you' ? { white: sides.black, black: sides.white } : next;
}

/** What the choice of sides comes to. */
export interface Plan {
  /** `board` is the player's own board, where Stockfish answers without the server. */
  readonly on: 'server' | 'board';
  /** What it takes, in words. */
  readonly note: string;
}

/** The newest so many games like the one that is chosen say how long it will take, and fewer than this say nothing. */
const LIKE_IT = 5;
const TOO_FEW = 3;

/** How long games between so many models took that thought for as long. */
function minutesWords(sides: Sides, effort: string, games: readonly Pick<AiGameRow, 'white' | 'black' | 'effort' | 'minutes' | 'status' | 'result'>[], most: number): string {
  const models = (white: string, black: string) => [white, black].filter(isClaude).length;
  const like = games
    .filter((game) => game.status === 'done' && game.result !== '*' && game.effort === effort && ![game.white.id, game.black.id].includes('you') && models(game.white.id, game.black.id) === models(sides.white, sides.black))
    .slice(0, LIKE_IT)
    .map(({ minutes }) => Math.max(1, Math.round(minutes)));
  if (like.length < TOO_FEW) return `A game takes 10 to ${most} minutes.`;
  const [least, longest] = [Math.min(...like), Math.max(...like)];
  return `The last ${like.length} like it took ${least === longest ? `about ${plural(least, 'minute')}` : `${least} to ${longest} minutes`}, and none takes more than ${most}.`;
}

/** What a game between them takes. `games` are those that were played, the newest first, and `most` the minutes it can last. */
export function planOf(sides: Sides, effort: string, games: Parameters<typeof minutesWords>[2], most: number): Plan {
  const both = [sides.white, sides.black];
  const claude = both.some(isClaude);
  if (both.includes('you')) {
    if (!claude) return { on: 'board', note: 'This one is played on your own board, and Stockfish answers at once.' };
    return { on: 'server', note: 'It uses your Claude plan for as long as you play.' };
  }
  if (!claude) return { on: 'server', note: 'Stockfish is quick, so this one is over in a minute or two, and it costs nothing.' };
  return { on: 'server', note: `${minutesWords(sides, effort, games, most)} It uses your Claude plan${effort === 'high' ? ', and more of it the longer they think' : ''}.` };
}
