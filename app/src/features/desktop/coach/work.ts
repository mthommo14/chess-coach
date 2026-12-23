// The coach's turn in words: what it is doing now, in two or three of them. Pure.
import type { AssistantItem, ChatState } from '@/features/chat/chatReducer';

const DOING: Readonly<Record<string, string>> = {
  get_profile: 'Reading your profile',
  query_data: 'Checking your stats',
  search_my_puzzles: 'Searching your games',
  search_library_puzzles: 'Searching puzzles',
  get_training_history: 'Checking your puzzles',
  create_puzzle_set: 'Making a set',
  build_training_set: 'Making a set',
  analyse_position: 'Asking Stockfish',
  explain_move: 'Asking Stockfish',
  job_status: 'Asking Stockfish',
  show_position: 'Setting the board',
  show_line: 'Setting the board',
  set_find_move: 'Setting the board',
  list_openings: 'Looking up openings',
  find_openings: 'Looking up openings',
  draft_opening_lesson: 'Writing the lesson',
  create_opening_lesson: 'Writing the lesson',
  list_games: 'Reading your games',
  review_game: 'Reading the game',
  get_mistakes: 'Reading your games',
  refresh_games: 'Fetching your games',
  analyse_game: 'Analysing the game',
  search_knowledge: 'Looking it up',
  read_knowledge: 'Looking it up',
  get_memory: 'Reading its notes',
  remember: 'Making a note',
  update_memory: 'Making a note',
};

const reply = (chat: ChatState): AssistantItem | null =>
  chat.items.find((item): item is AssistantItem => item.kind === 'assistant' && item.id === chat.turn.assistantId) ?? null;

/** What the coach is doing, or null when it is not working. */
export function workOf(chat: ChatState): string | null {
  if (chat.turn.status === 'idle') return null;
  if (chat.turn.status === 'stopping') return 'Stopping';
  const parts = reply(chat)?.parts ?? [];
  const tool = parts.findLast((part) => part.kind === 'tool' && part.status === 'running');
  if (tool?.kind === 'tool') return Object.hasOwn(DOING, tool.name) ? DOING[tool.name]! : 'Working on it';
  return parts.length > 0 ? 'Checking its answer' : 'Thinking';
}

/**
 * A turn that has moved to another board, with what stays behind: the question, and a finished reply that holds only
 * what the coach made. Both boards carry on the same conversation with the server.
 */
export function splitTurn(chat: ChatState): { readonly left: ChatState; readonly moved: ChatState } {
  const at = chat.items.findIndex((item) => item.id === chat.turn.assistantId);
  const answer = chat.items[at];
  if (answer?.kind !== 'assistant') return { left: chat, moved: { ...chat, items: [] } };
  const question = chat.items[at - 1];
  const made = answer.parts.filter((part) => part.kind === 'lesson');
  return {
    left: {
      ...chat,
      items: chat.items.map((item) => (item === answer ? { ...answer, parts: made, status: 'done' as const } : item)),
      turn: { status: 'idle', startedAt: null, assistantId: null },
    },
    moved: { ...chat, items: [...(question?.kind === 'user' ? [question] : []), answer] },
  };
}
