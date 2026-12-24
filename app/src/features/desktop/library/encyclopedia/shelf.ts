// How the notes of the encyclopedia are told apart, and what one of them leads to. Pure.
import type { Color, EncyclopediaFound, LevelName, Note, NoteBoard, NoteSummary } from '@/api/types';

import { plural } from '../../format';
import { fenAt, lineFrom } from '../../store/line';
import { START_FEN } from '../../store/model';
import { shortOpening } from '../../store/names';

// ---------- who a note is for ----------

const NOTE_RANK: Readonly<Record<NoteSummary['level'], number>> = { beginner: 0, improver: 1, club: 2, expert: 3, everyone: -1 };
const PLAYER_RANK = { new: 0, beginner: 1, club: 2, strong: 3, master: 3 } as const satisfies Readonly<Record<LevelName, number>>;
export type PlayerRank = (typeof PLAYER_RANK)[LevelName];

/** Somebody whose level is not known yet is taken for one who knows the rules. */
export const rankOf = (level: LevelName | null): PlayerRank => PLAYER_RANK[level ?? 'beginner'];

/** How far a note is from what suits the player: what is too hard is further away than what is too easy, and a beginner is served by both of the first two. */
export function suits(level: NoteSummary['level'], rank: PlayerRank): number {
  const above = NOTE_RANK[level] - rank;
  if (above > 0) return above * 2;
  return rank === 1 ? 0 : -above;
}

const FOR = { improver: 'Written for players who know the basics', club: 'Written for club players', expert: 'Written for strong players' } as const;

/** Said beside the title, and only when the note is above how well the player plays. */
export const writtenFor = (level: NoteSummary['level'], rank: PlayerRank): string | null => (NOTE_RANK[level] > rank && level in FOR ? FOR[level as keyof typeof FOR] : null);

/** A topic is read from the top, so what comes first in it is what one begins with. */
const GROUPS = [
  { level: 'beginner', title: 'To begin with' },
  { level: 'everyone', title: 'For everyone' },
  { level: 'improver', title: 'A step further' },
  { level: 'club', title: 'For club players' },
  { level: 'expert', title: 'For strong players' },
] as const satisfies readonly { readonly level: NoteSummary['level']; readonly title: string }[];

export interface Group {
  readonly title: string;
  readonly notes: readonly NoteSummary[];
}

/** The notes of a topic by who they are for. Those that can be told by a board come first, in the order they have otherwise. */
export const groupsOf = (notes: readonly NoteSummary[]): readonly Group[] =>
  GROUPS.map(({ level, title }) => {
    const some = notes.filter((note) => note.level === level);
    return { title, notes: [...some.filter((note) => note.board), ...some.filter((note) => !note.board)] };
  }).filter((group) => group.notes.length > 0);

/** The notes before and after one in its topic, in the order in which the topic has them. */
export function besides(notes: readonly NoteSummary[], id: string): { readonly before: NoteSummary | null; readonly after: NoteSummary | null } {
  const all = groupsOf(notes).flatMap((group) => group.notes);
  const at = all.findIndex((note) => note.id === id);
  return at < 0 ? { before: null, after: null } : { before: all[at - 1] ?? null, after: all[at + 1] ?? null };
}

// ---------- one note ----------

/** The server puts each sentence on a line of its own, and here each is a short paragraph. Lists stay as they are. */
export const paragraphs = (text: string): string => text.replace(/([^\n])\n(?=[^\n\s*\-\d|])/g, '$1\n\n');

/** "Paul Morphy against Duke of Brunswick, Paris, 1858. White won." */
export function gameWords({ white, black, event, year, result }: NonNullable<Note['game']>): string {
  const how = { '1-0': 'White won.', '0-1': 'Black won.', '1/2-1/2': 'A draw.' }[result];
  return [`${white} against ${black}, ${event}, ${year}.`, how].filter(Boolean).join(' ');
}

/** Where a note has something from, by the name people know: "Wikipedia". */
export function sourceName(address: string): string {
  const host = new URL(address).host.replace(/^www\./, '');
  return host.endsWith('wikipedia.org') ? 'Wikipedia' : host === 'pgnmentor.com' ? 'PGN Mentor' : host;
}

/** What stands beside a diagram: what is so there, and the sentence about it. */
export function captionOf({ name, text, verdict, question }: Pick<NoteBoard, 'name' | 'text' | 'verdict' | 'question'>, { title, game }: Pick<Note, 'title' | 'game'>, asks: boolean): { readonly head: string | null; readonly says: string | null } {
  if (asks) return { head: 'A move to find', says: question };
  // That a move is allowed is only what the note is checked by.
  const known = verdict && !/ is allowed$/.test(verdict) ? verdict : null;
  // The first board of an opening or of a game is called like the note.
  if (text === title) return { head: game ? 'The whole game' : 'How it begins', says: known && `${known}.` };
  return { head: name ?? known, says: text };
}

/** Where a diagram is taken: an opening and a whole game are what they lead to, and all else is where it begins. */
export const pointOf = ({ start_fen: start, moves }: Pick<NoteBoard, 'start_fen' | 'moves'>, asks: boolean): number => (!asks && start === START_FEN ? moves.length : 0);

export interface PlayOut {
  readonly fen: string;
  readonly color: Color;
  readonly goal: 'win' | 'draw' | null;
  readonly title: string;
  /** What it is, for the row. */
  readonly detail: string;
}

/** A position of the note that is worth playing on against Stockfish: an opening from its side, or an ending with a known result. */
export function playOut(note: Pick<Note, 'topic' | 'title' | 'opening' | 'boards'>): PlayOut | null {
  const title = note.title.replace(/^The /, '');
  if (note.topic === 'openings') {
    const [board] = note.boards;
    if (!board || board.answer) return null;
    const line = lineFrom(board.start_fen, board.moves, 'lesson');
    return { fen: fenAt({ ...line, cursor: line.moves.length }), color: board.orientation, goal: null, title: `${shortOpening(title)} against Stockfish`, detail: `You have ${board.orientation === 'white' ? 'White' : 'Black'}, from where the opening begins` };
  }
  if (note.topic !== 'endgames') return null;
  for (const { start_fen: fen, verdict, moves } of note.boards) {
    if (moves.length > 0) continue;
    const wins = /^(White|Black) wins$/.exec(verdict ?? '')?.[1]?.toLowerCase() as Color | undefined;
    if (wins) return { fen, color: wins, goal: 'win', title, detail: 'Win it against Stockfish' };
    if (verdict !== 'Draw') continue;
    // The side with less has something to hold.
    const color = weaker(fen);
    if (color) return { fen, color, goal: 'draw', title, detail: 'Hold it against Stockfish' };
  }
  return null;
}

const WORTH: Readonly<Record<string, number>> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

function weaker(fen: string): Color | null {
  let balance = 0;
  for (const letter of fen.split(' ')[0]!) balance += (WORTH[letter.toLowerCase()] ?? 0) * (letter === letter.toLowerCase() ? -1 : 1);
  return balance === 0 ? null : balance > 0 ? 'black' : 'white';
}

export const puzzleCount = (count: number) => count.toLocaleString('en-US');

// ---------- the search ----------

/** Ways to say it for somebody who does not know the word. Each of them finds the right note first. */
export const EXAMPLES = ['horse attacks two pieces', 'king and rook move together', 'no legal moves', 'four move checkmate'] as const;

export const foundWords = ({ notes, openings }: EncyclopediaFound): string => (notes.length + openings.length === 0 ? 'Nothing found' : `${plural(notes.length + openings.length, 'thing')} found`);
