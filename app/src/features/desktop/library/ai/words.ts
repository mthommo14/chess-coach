// What the page of AI games says, worked out from the games as the server has them. Pure.
import type { AiGameRow, AiPlayers } from '@/api/types';

import { called, endingWords, leading, outcomeOf, pauseWords } from '../../aiModel';
import { evaluationWords, plural } from '../../format';
import { aiSide, aiTitle } from '../../store/subjects';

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
  const models = [white, black].filter(({ id }) => id.startsWith('claude-'));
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
export function finishedRow(game: Pick<AiGameRow, 'status' | 'white' | 'black' | 'result' | 'ended_by' | 'turning_move' | 'plies'>): { readonly title: string; readonly detail: string; readonly end: string } {
  const how = endingWords(game);
  return {
    title: outcomeOf(game) ?? aiTitle(game),
    detail: [how && `${how}.`, game.status === 'reviewing' ? 'Stockfish is looking at it.' : game.turning_move && `It turned on ${game.turning_move}.`].filter(Boolean).join(' '),
    end: plural(moveCount(game.plies), 'move'),
  };
}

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

export function planOf({ white, black }: Sides): Plan {
  const both = [white, black];
  const claude = both.some((id) => id.startsWith('claude-'));
  if (both.includes('you')) {
    if (!claude) return { on: 'board', note: 'This one is played on your own board, and Stockfish answers at once.' };
    return { on: 'server', note: 'One game at a time. It uses your Claude plan for as long as you play.' };
  }
  if (!claude) return { on: 'server', note: 'One game at a time. Stockfish is quick, so this one is over in a minute or two.' };
  return { on: 'server', note: 'One game at a time. A game takes 10 to 60 minutes and uses your Claude plan.' };
}
