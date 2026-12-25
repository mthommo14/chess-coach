import type { ChatEvent, PuzzleSetSummary } from '@/api/types';

import {
  chatReducer,
  DROPPED_MESSAGE,
  INITIAL_CHAT_STATE,
  SESSION_LOST_MESSAGE,
  type AssistantItem,
  type ChatAction,
  type ChatState,
  type UserItem,
  canStop,
  CLOSED_MESSAGE,
  STOP_GUARD_MS,
} from './chatReducer';

const NOW = '2026-12-20T03:15:00Z';
const SET: PuzzleSetSummary = {
  id: 'set_01JFZ3M0XK',
  title: 'Knight forks you missed',
  rationale: 'Your biggest cluster is missed forks.',
  created_at: NOW,
  count: 10,
  attempted: 0,
  solved_first_try: 0,
};

let partCounter = 0;
const event = (value: ChatEvent): ChatAction => ({ type: 'event', event: value, partId: `p${++partCounter}` });

function user(text: string, id = 'u1'): UserItem {
  return { kind: 'user', id, text, createdAt: NOW, board: null };
}

function start(state: ChatState = INITIAL_CHAT_STATE, text = 'Can I have 10 puzzles?'): ChatState {
  return chatReducer(state, { type: 'turn_started', user: user(text), assistantId: 'a1', now: NOW });
}

function run(state: ChatState, actions: readonly ChatAction[]): ChatState {
  return actions.reduce(chatReducer, state);
}

function assistant(state: ChatState): AssistantItem {
  const item = state.items.find((candidate) => candidate.kind === 'assistant');
  if (!item || item.kind !== 'assistant') throw new Error('no assistant item');
  return item;
}

describe('chatReducer', () => {
  it('starts a turn with the user message and an empty streaming reply', () => {
    const state = start();
    expect(state.items.map((item) => item.kind)).toEqual(['user', 'assistant']);
    expect(state.turn).toEqual({ status: 'running', startedAt: NOW, assistantId: 'a1' });
    expect(assistant(state).status).toBe('streaming');
  });

  it('records the session and joins text deltas into one text part', () => {
    const state = run(start(), [
      event({ event: 'session', data: { session_id: 'ses_1', turn: 1 } }),
      event({ event: 'text_delta', data: { text: 'Good ' } }),
      event({ event: 'text_delta', data: { text: 'idea, ' } }),
      event({ event: 'text_delta', data: { text: '**Alex**.' } }),
    ]);
    expect(state.sessionId).toBe('ses_1');
    expect(assistant(state).parts).toEqual([
      { kind: 'text', id: expect.any(String), text: 'Good idea, **Alex**.' },
    ]);
  });

  it('adds a tool row on tool_start and completes it with its summary on tool_end', () => {
    const running = run(start(), [
      event({ event: 'tool_start', data: { id: 't1', name: 'search_my_puzzles', label: 'Searching your games' } }),
    ]);
    expect(assistant(running).parts).toEqual([
      expect.objectContaining({ kind: 'tool', toolId: 't1', label: 'Searching your games', status: 'running', summary: null }),
    ]);
    const finished = chatReducer(running, event({ event: 'tool_end', data: { id: 't1', ok: true, summary: 'Found 23 puzzles' } }));
    expect(assistant(finished).parts).toEqual([
      expect.objectContaining({ kind: 'tool', status: 'ok', summary: 'Found 23 puzzles' }),
    ]);
    const failed = chatReducer(running, event({ event: 'tool_end', data: { id: 't1', ok: false, summary: 'No games found' } }));
    expect(assistant(failed).parts[0]).toEqual(expect.objectContaining({ status: 'failed', summary: 'No games found' }));
  });

  it('keeps a board snapshot where the coach put something on the board, and the board a message was sent with', () => {
    const board = {
      mode: 'free' as const,
      event_id: null,
      puzzle: null,
      orientation: 'white' as const,
      start_fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      moves: [],
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      answer: null,
    };
    const shown = {
      id: 'board_1',
      kind: 'position' as const,
      fen: board.fen,
      orientation: 'white' as const,
      caption: 'The start.',
      arrows: [],
      highlights: [],
      moves: [],
      prompt: null,
      answers: [],
      answer_kind: null,
    };
    let state = chatReducer(INITIAL_CHAT_STATE, {
      type: 'turn_started',
      user: { ...user('What if I play e4?'), board },
      assistantId: 'a1',
      now: NOW,
    });
    state = run(state, [
      event({ event: 'session', data: { session_id: 's1', turn: 1 } }),
      event({ event: 'text_delta', data: { text: 'Like this.' } }),
      event({ event: 'board', data: shown }),
      event({ event: 'done', data: {} }),
    ]);
    expect(assistant(state).parts.map((part) => part.kind)).toEqual(['text', 'board']);
    expect(assistant(state).parts[1]).toEqual(expect.objectContaining({ kind: 'board', event: shown }));
    expect(state.items[0]).toEqual(expect.objectContaining({ kind: 'user', board }));
  });

  it('keeps a lesson card where it arrived', () => {
    const lesson = {
      id: 'lesson_1',
      title: 'Vienna Gambit for White',
      opening: { name: 'Vienna Game: Vienna Gambit', eco: 'C29' },
      side: 'white' as const,
      line_count: 4,
      drilled_lines: 0,
      puzzle_set_id: null,
      created_at: NOW,
      board: null,
    };
    const state = run(start(), [event({ event: 'lesson', data: { lesson } }), event({ event: 'done', data: {} })]);
    expect(assistant(state).parts).toEqual([expect.objectContaining({ kind: 'lesson', lesson })]);
  });

  it('keeps a puzzle set card between text parts, in arrival order', () => {
    const state = run(start(), [
      event({ event: 'text_delta', data: { text: 'Here you go.' } }),
      event({ event: 'tool_start', data: { id: 't1', name: 'create_puzzle_set', label: 'Building your set' } }),
      event({ event: 'tool_end', data: { id: 't1', ok: true, summary: 'Created a set of 10' } }),
      event({ event: 'puzzle_set', data: { set: SET } }),
      event({ event: 'text_delta', data: { text: 'Start with the forks.' } }),
      event({ event: 'done', data: {} }),
    ]);
    const parts = assistant(state).parts;
    expect(parts.map((part) => part.kind)).toEqual(['text', 'tool', 'puzzle_set', 'text']);
    expect(parts[2]).toEqual(expect.objectContaining({ kind: 'puzzle_set', set: SET }));
    expect(parts[3]).toEqual(expect.objectContaining({ text: 'Start with the forks.' }));
    expect(assistant(state).status).toBe('done');
    expect(state.turn.status).toBe('idle');
  });

  it('fails the reply on an error event mid-stream, keeps the partial text and offers retry', () => {
    const state = run(start(), [
      event({ event: 'session', data: { session_id: 'ses_1', turn: 1 } }),
      event({ event: 'text_delta', data: { text: 'Let me look' } }),
      event({ event: 'tool_start', data: { id: 't1', name: 'search_my_games', label: 'Searching your games' } }),
      event({ event: 'error', data: { code: 'unavailable', message: 'The analysis service stopped responding.' } }),
      event({ event: 'done', data: {} }),
    ]);
    expect(assistant(state).status).toBe('failed');
    expect(assistant(state).parts[0]).toEqual(expect.objectContaining({ text: 'Let me look' }));
    expect(assistant(state).parts[1]).toEqual(expect.objectContaining({ status: 'failed' }));
    expect(state.turn.status).toBe('idle');
    expect(state.error).toEqual({ kind: 'failed', message: 'The analysis service stopped responding.', retryOf: 'u1' });
  });

  it('retries by replacing the failed reply under the same user message', () => {
    const failed = run(start(), [
      event({ event: 'error', data: { code: 'internal', message: 'Oops.' } }),
      event({ event: 'done', data: {} }),
    ]);
    const retried = chatReducer(failed, { type: 'turn_started', user: user('Can I have 10 puzzles?'), assistantId: 'a2', now: NOW, retry: true });
    expect(retried.items.map((item) => item.id)).toEqual(['u1', 'a2']);
    expect(retried.error).toBeNull();
    expect(retried.turn.status).toBe('running');
  });

  it('marks the reply stopped when an interrupt ends the stream with done', () => {
    const state = run(start(), [
      event({ event: 'text_delta', data: { text: 'Half a' } }),
      event({ event: 'tool_start', data: { id: 't1', name: 'search_library', label: 'Searching the library' } }),
      { type: 'stop_requested' },
    ]);
    expect(state.turn.status).toBe('stopping');
    const done = chatReducer(state, event({ event: 'done', data: {} }));
    expect(done.turn.status).toBe('idle');
    expect(assistant(done).status).toBe('stopped');
    expect(assistant(done).parts[1]).toEqual(expect.objectContaining({ status: 'stopped' }));
    expect(done.error).toBeNull();
  });

  it('shows a tool call that ends unsuccessfully after Stop as stopped, not failed', () => {
    const state = run(start(), [
      event({ event: 'tool_start', data: { id: 't1', name: 'query_data', label: 'Querying your data' } }),
      event({ event: 'tool_start', data: { id: 't2', name: 'query_data', label: 'Querying your data' } }),
      event({ event: 'tool_end', data: { id: 't1', ok: false, summary: 'That did not work' } }),
      { type: 'stop_requested' },
      event({ event: 'tool_end', data: { id: 't2', ok: false, summary: 'Stopped' } }),
      event({ event: 'done', data: {} }),
    ]);
    expect(assistant(state).parts.map((part) => (part.kind === 'tool' ? part.status : part.kind))).toEqual(['failed', 'stopped']);
  });

  it('carries on in a new conversation when the backend no longer has the saved one', () => {
    // An earlier exchange in a conversation the backend has since lost, then a new message.
    const earlier = run(start(), [event({ event: 'session', data: { session_id: 'old', turn: 1 } }), event({ event: 'done', data: {} })]);
    const sent = chatReducer(earlier, { type: 'turn_started', user: user('Hello?', 'u2'), assistantId: 'a2', now: NOW });
    const lost = chatReducer(sent, { type: 'session_lost', noticeId: 'n1', now: NOW });
    expect(lost.sessionId).toBeNull();
    expect(lost.error).toBeNull();
    expect(lost.turn.status).toBe('idle');
    expect(lost.items.map((item) => item.id)).toEqual(['u1', 'a1', 'n1', 'u2']);
    expect(lost.items[2]).toEqual({ kind: 'notice', id: 'n1', text: SESSION_LOST_MESSAGE, createdAt: NOW });
    // The message is resent in the new conversation, after the notice.
    const resent = run(lost, [
      { type: 'turn_started', user: user('Hello?', 'u2'), assistantId: 'a3', now: NOW, retry: true },
      event({ event: 'session', data: { session_id: 'new', turn: 1 } }),
    ]);
    expect(resent.items.map((item) => item.id)).toEqual(['u1', 'a1', 'n1', 'u2', 'a3']);
    expect(resent.sessionId).toBe('new');
  });

  it('says nothing of a conversation above when the message is the first one', () => {
    const lost = chatReducer(start(), { type: 'session_lost', noticeId: 'n1', now: NOW });
    expect(lost.items.map((item) => item.id)).toEqual(['u1']);
  });

  it('says once that a conversation is gone, also when the new one is gone as well', () => {
    const sent = chatReducer(run(start(), [event({ event: 'done', data: {} })]), { type: 'turn_started', user: user('Hello?', 'u2'), assistantId: 'a2', now: NOW });
    const lost = run(sent, [
      { type: 'session_lost', noticeId: 'n1', now: NOW },
      { type: 'turn_started', user: user('Hello?', 'u2'), assistantId: 'a3', now: NOW, retry: true },
      { type: 'session_lost', noticeId: 'n2', now: NOW },
    ]);
    expect(lost.items.map((item) => item.id)).toEqual(['u1', 'a1', 'n1', 'u2']);
  });

  it('treats an early close as a dropped connection, unless the user asked to stop', () => {
    const dropped = chatReducer(start(), { type: 'stream_closed_early' });
    expect(dropped.error).toEqual({ kind: 'dropped', message: DROPPED_MESSAGE, retryOf: 'u1' });
    const stopped = run(start(), [{ type: 'stop_requested' }, { type: 'stream_closed_early' }]);
    expect(stopped.error).toBeNull();
    expect(assistant(stopped).status).toBe('stopped');
  });

  it('removes the empty reply when a turn cannot start, such as a 409', () => {
    const state = chatReducer(start(), { type: 'turn_failed', code: 'conflict', message: 'A reply is already running.' });
    expect(state.items.map((item) => item.kind)).toEqual(['user']);
    expect(state.error).toEqual({ kind: 'conflict', message: 'A reply is already running.', retryOf: 'u1' });
    const unreachable = chatReducer(start(), { type: 'turn_failed', code: 'unavailable', message: "Can't reach the coach." });
    expect(unreachable.error?.kind).toBe('unreachable');
  });

  it('ignores stray events once the turn is over', () => {
    const done = run(start(), [event({ event: 'done', data: {} })]);
    expect(chatReducer(done, event({ event: 'text_delta', data: { text: 'late' } }))).toBe(done);
  });

  it('settles a reply left streaming when the app restarted', () => {
    const streaming = run(start(), [
      event({ event: 'session', data: { session_id: 'ses_1', turn: 1 } }),
      event({ event: 'tool_start', data: { id: 't1', name: 'x', label: 'Working' } }),
    ]);
    const hydrated = chatReducer(INITIAL_CHAT_STATE, { type: 'hydrate', sessionId: 'ses_1', items: streaming.items });
    expect(hydrated.turn.status).toBe('idle');
    // The player did not stop it: the app closed. He is told so and can send the message again.
    expect(assistant(hydrated).status).toBe('failed');
    expect(assistant(hydrated).parts[0]).toEqual(expect.objectContaining({ status: 'stopped' }));
    expect(hydrated.error).toEqual({ kind: 'dropped', message: CLOSED_MESSAGE, retryOf: 'u1' });
    const finished = run(start(), [event({ event: 'done', data: {} })]);
    expect(chatReducer(INITIAL_CHAT_STATE, { type: 'hydrate', sessionId: null, items: finished.items }).error).toBeNull();
  });

  it('takes in what is said outside a turn, before an answer that is being written, and puts right what is there', () => {
    const said = (id: string, text: string): AssistantItem => ({ kind: 'assistant', id, parts: [{ kind: 'text', id: `t${id}`, text }], createdAt: NOW, status: 'done' });
    const ids = (state: ChatState) => state.items.map((item) => item.id);
    const quiet = chatReducer(INITIAL_CHAT_STATE, { type: 'said', items: [said('w1', 'The knight takes.'), said('w2', 'Your move.')] });
    expect(ids(quiet)).toEqual(['w1', 'w2']);
    const again = chatReducer(quiet, { type: 'said', items: [said('w1', 'The knight takes on f7.')] });
    expect(ids(again)).toEqual(['w1', 'w2']);
    expect(again.items[0]).toEqual(said('w1', 'The knight takes on f7.'));
    const writing = chatReducer(start(quiet), { type: 'said', items: [said('w3', 'Next.')] });
    expect(ids(writing)).toEqual(['w1', 'w2', 'u1', 'w3', 'a1']);
    expect(writing.turn.status).toBe('running');
  });

  it('ignores a tap on Stop that is the second half of a double tap on Send', () => {
    const turn = start().turn;
    const sent = Date.parse(turn.startedAt!);
    expect(canStop(turn, sent + 100)).toBe(false);
    expect(canStop(turn, sent + STOP_GUARD_MS)).toBe(true);
    expect(canStop({ ...turn, status: 'stopping' }, sent + 5000)).toBe(false);
  });

  it('starts a new chat only when no turn is running', () => {
    const running = start();
    expect(chatReducer(running, { type: 'new_chat' })).toBe(running);
    const idle = run(running, [event({ event: 'done', data: {} })]);
    expect(chatReducer(idle, { type: 'new_chat' })).toEqual(INITIAL_CHAT_STATE);
  });
});
