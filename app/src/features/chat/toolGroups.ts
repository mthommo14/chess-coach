// A reply's tool calls, grouped the way T3's work log groups them: a run of calls shows as one
// line, the running call while it works and a past-tense summary once the run is over.
import { joinWords } from '@/features/puzzle/setProgress';

import type { AssistantPart } from './chatReducer';

export type ToolPart = Extract<AssistantPart, { kind: 'tool' }>;

export type ReplyBlock =
  | { readonly kind: 'tools'; readonly id: string; readonly parts: readonly ToolPart[] }
  | Exclude<AssistantPart, { kind: 'tool' }>;

/** Consecutive tool calls become one block; text, cards and board snapshots stay as they are. */
export function groupReplyParts(parts: readonly AssistantPart[]): ReplyBlock[] {
  const blocks: ReplyBlock[] = [];
  for (const part of parts) {
    const last = blocks[blocks.length - 1];
    if (part.kind !== 'tool') blocks.push(part);
    else if (last?.kind === 'tools') blocks[blocks.length - 1] = { ...last, parts: [...last.parts, part] };
    else blocks.push({ kind: 'tools', id: part.id, parts: [part] });
  }
  return blocks;
}

// What each of the coach's tools did, in the past tense, as he would say it.
const DONE: Readonly<Record<string, string>> = {
  get_profile: 'read your profile',
  search_my_puzzles: 'searched your games',
  search_library_puzzles: 'searched the library',
  list_openings: 'looked up openings',
  create_puzzle_set: 'made a puzzle set',
  get_training_history: 'checked your puzzle history',
  analyse_position: 'asked Stockfish',
  query_data: 'checked your stats',
  show_position: 'put a position on your board',
  show_line: 'played a line on your board',
  set_find_move: 'set you a position',
  find_openings: 'looked in the opening book',
  draft_opening_lesson: 'drafted the lesson',
  create_opening_lesson: 'made the lesson',
  list_games: 'looked at your games',
  review_game: 'reviewed the game',
  get_mistakes: 'looked for repeated mistakes',
  refresh_games: 'fetched your new games',
  analyse_game: 'analysed the game',
  job_status: 'waited for Stockfish',
  build_training_set: 'made a puzzle set',
  search_knowledge: 'looked it up',
  read_knowledge: 'read the notes',
  get_memory: 'remembered where we were',
  remember: 'made a note',
  update_memory: 'updated the notes',
  training_plan: 'looked at your plan',
  write_pgn: 'wrote the PGN',
  start_practice_game: 'set up a practice game',
  play_practice_move: 'played the move',
};

/** "Read your profile, searched your games and made a puzzle set": one line for a finished run. */
export function toolGroupSummary(parts: readonly ToolPart[]): string {
  const worked = parts.filter((part) => part.status !== 'failed');
  if (worked.length === 0) return parts.length === 1 ? 'One step did not work' : 'Some steps did not work';
  const done = worked.map((part) => (Object.prototype.hasOwnProperty.call(DONE, part.name) ? DONE[part.name]! : part.label.toLowerCase()));
  const text = joinWords([...new Set(done)]);
  return text.charAt(0).toUpperCase() + text.slice(1);
}
