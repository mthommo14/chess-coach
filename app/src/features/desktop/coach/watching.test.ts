import type { PuzzleSet } from '@/api/types';
import { INITIAL_CHAT_STATE } from '@/features/chat/chatReducer';
import { sessionAt } from '@/features/puzzle/session';

import { boardForCoach } from '../store/forCoach';
import { freeBoard, newBoard, START_FEN, type Board, type Thread } from '../store/model';
import { actOnPuzzle, playOn, sessionOf } from '../store/subjects';
import { makeThread } from '../store/threads';
import { asChoices, say, sayWords } from '../store/words';
import { foundSince, sayable, watchedAt, withoutAnswered } from './watching';

const puzzle = (id: string) => ({ id, kind: 'tactic', fen: START_FEN, orientation: 'white', lead_in: null, fen_before_lead_in: null, solution: [{ uci: 'e2e4', san: 'e4' }], acceptable: [], refutation: [], explanation: '' });
const set = { id: 's', puzzles: [puzzle('a'), puzzle('b')] } as unknown as PuzzleSet;
const at = (index: number): Board => newBoard('b', { kind: 'puzzles', id: 's', title: null, count: 2, done: 0, resume: null, waits: null, session: sessionAt({ set, progress: { version: 1, results: {} } as never }, index, 0) });
const act = (board: Board, action: Parameters<typeof actOnPuzzle>[1]) => actOnPuzzle(board, action);

test('there is something new to look at after each try, at the end of a puzzle and at the end of the set', () => {
  const fresh = act(at(0), { type: 'lead_in_played', now: 0 });
  const missed = act(fresh, { type: 'move', uci: 'a2a3', now: 1 });
  const again = act(missed, { type: 'move', uci: 'h2h3', now: 2 });
  const solved = act(again, { type: 'move', uci: 'e2e4', now: 3 });
  const seen = [fresh, missed, again, solved, at(1), at(2)].map(watchedAt);
  expect(new Set(seen).size).toBe(seen.length);
  expect(seen[3]).toBe('s a solved');
  expect(seen[5]).toBe('s over');
});

test('help that was offered stays after a wrong move and goes with a right one', () => {
  expect(foundSince('s a 0 0', 's a 0 1')).toBe(false);
  expect(foundSince('s a 0 1', 's a 2 1')).toBe(true);
  expect(foundSince('s a 0 1', 's a solved')).toBe(true);
  expect(foundSince('s a 0 1', 's b 0 0')).toBe(true);
});

const ASKS = { reason: 'stuck', text: 'Shall I give you a clue?', choices: { prompt: null, options: [{ label: 'Give me a clue', message: 'Give me a clue.', do: null }] } } as const;

test('whether a clue is wanted is not asked once there was one in the puzzle, or a move is being looked at', () => {
  const fresh = act(at(0), { type: 'lead_in_played', now: 0 });
  const asked = (board: Board) => sayable(ASKS as never, sessionOf(board)!.puzzle);
  const missed = act(fresh, { type: 'move', uci: 'a2a3', now: 1 });
  expect([fresh, missed].map(asked)).toEqual([ASKS, ASKS]);
  expect([act(fresh, { type: 'hint' }), act(fresh, { type: 'clue' }), act(fresh, { type: 'told' }), act(fresh, { type: 'move', uci: 'd2d4', now: 1, weigh: true })].map(asked)).toEqual([null, null, null, null]);
  // Everything else is said as before.
  const clue = { ...ASKS, reason: 'second_miss' };
  expect(sayable(clue as never, sessionOf(act(missed, { type: 'hint' }))!.puzzle)).toBe(clue);
});

test('nobody is asked whether they want a clue while another question of the app is open', () => {
  const fresh = sessionOf(act(at(0), { type: 'lead_in_played', now: 0 }))!.puzzle;
  const option = { label: 'Yes, show me', message: 'Yes, show me.', detail: null, start: null, begins: { kind: 'game', id: 'g1', ply: 68 } } as const;
  expect(sayable(ASKS as never, fresh, { prompt: null, options: [option] })).toBeNull();
  expect(sayable(ASKS as never, fresh, asChoices(ASKS.choices as never, 'b'))).toBe(ASKS);
  const clue = { ...ASKS, reason: 'second_miss' };
  expect(sayable(clue as never, fresh, { prompt: null, options: [option] })).toBe(clue);
});

test('the question whether a clue is wanted goes with the next move, with its buttons', () => {
  const fresh = act(at(0), { type: 'lead_in_played', now: 0 });
  const thread = makeThread('t', 'teal', [fresh], { chat: { ...INITIAL_CHAT_STATE, items: [] } });
  const said = { set: 's', puzzle: 'a', reason: 'stuck', text: ASKS.text } as const;
  const asked: Thread = {
    ...thread,
    chat: say(thread, [{ ...sayWords('q', ASKS.text, ''), board: boardForCoach(fresh, thread) }]),
    choices: asChoices(ASKS.choices as never, 'b'),
    watch: { ...thread.watch, said: [said] },
  };
  expect(withoutAnswered(asked)).toBe(asked);
  const on = (board: Board): Thread => ({ ...asked, boards: [board] });
  const missed = act(fresh, { type: 'move', uci: 'a2a3', now: 1 });
  // Also while the move is still being weighed, and after it was wrong.
  for (const board of [act(fresh, { type: 'move', uci: 'a2a3', now: 1, weigh: true }), missed, act(fresh, { type: 'move', uci: 'e2e4', now: 1 }), act(fresh, { type: 'hint' }), at(1)]) {
    const left = withoutAnswered(on(board));
    expect([left.chat.items, left.choices]).toEqual([[], null]);
    // It is not asked a second time.
    expect(left.watch.said).toEqual([said]);
  }
  // Once it was answered it is part of the talk.
  const mine = { kind: 'user', id: 'u', text: 'Give me a clue.', createdAt: '', local: 0 } as const;
  const answered = { ...on(missed), chat: say(asked, [mine]) };
  expect(withoutAnswered(answered)).toBe(answered);
  // And a clue is no question.
  const clue = { ...on(missed), watch: { ...asked.watch, said: [{ ...said, reason: 'second_miss' as const }] } };
  expect(withoutAnswered(clue)).toBe(clue);
});

test('"look at it once more" goes once the puzzle was tried again and solved, and its buttons stay', () => {
  const fresh = act(at(0), { type: 'lead_in_played', now: 0 });
  const thread = makeThread('t', 'teal', [fresh], { chat: { ...INITIAL_CHAT_STATE, items: [] } });
  const said = { set: 's', puzzle: 'a', reason: 'missed', text: 'Why a works. Look at it once more before you go on.' } as const;
  const why = asChoices({ prompt: null, options: [{ label: 'Why does it work?', message: 'Why does it work?' }] }, 'b');
  const remarked: Thread = { ...thread, chat: say(thread, [{ ...sayWords('q', said.text, ''), board: boardForCoach(fresh, thread) }]), choices: why, watch: { ...thread.watch, said: [said] } };
  expect(withoutAnswered(remarked)).toBe(remarked); // it is being tried again
  const solved: Thread = { ...remarked, boards: [act(fresh, { type: 'move', uci: 'e2e4', now: 1 })] };
  const left = withoutAnswered(solved);
  expect([left.chat.items, left.choices, left.watch.said]).toEqual([[], why, [said]]);
  // Once something was said after it, it is part of the talk.
  const answered = { ...solved, chat: say(remarked, [{ kind: 'user', id: 'u', text: 'Why?', createdAt: '', local: 0 }]) };
  expect(withoutAnswered(answered)).toBe(answered);
});

test('the clue that came before "look at it once more" stays when that goes', () => {
  const fresh = act(at(0), { type: 'lead_in_played', now: 0 });
  const thread = makeThread('t', 'teal', [fresh], { chat: { ...INITIAL_CHAT_STATE, items: [] } });
  const words = { clue: 'Look at the pawn in front of your king.', remark: 'Why a works. Look at it once more before you go on.' };
  const clued: Thread = { ...thread, chat: say(thread, [{ ...sayWords('c', words.clue, ''), board: boardForCoach(fresh, thread) }]) };
  const said = [{ set: 's', puzzle: 'a', reason: 'second_miss', text: words.clue }, { set: 's', puzzle: 'a', reason: 'missed', text: words.remark }] as const;
  const solved: Thread = {
    ...clued,
    boards: [act(fresh, { type: 'move', uci: 'e2e4', now: 1 })],
    chat: say(clued, [{ ...sayWords('q', words.remark, ''), board: boardForCoach(fresh, clued) }]),
    watch: { ...thread.watch, said },
  };
  const left = withoutAnswered(solved);
  expect(left.chat.items).toEqual(clued.chat.items);
  // The page looks again after every change of the thread.
  expect(withoutAnswered(left)).toBe(left);
});

test('practice without an end has no end to speak about', () => {
  const endless = { ...set, endless: true } as PuzzleSet;
  const waits = newBoard('b', { kind: 'puzzles', id: 's', title: null, count: 0, done: 0, resume: null, waits: null, session: sessionAt({ set: endless, progress: { version: 1, results: {} } as never }, 2, 0) });
  expect(watchedAt(waits)).toBeNull();
});

test('a hint or a drawn arrow is nothing to ask about, and neither is a puzzle that was passed over', () => {
  const fresh = act(at(0), { type: 'lead_in_played', now: 0 });
  expect(watchedAt(act(fresh, { type: 'hint' }))).toBe(watchedAt(fresh));
  expect(watchedAt(act(fresh, { type: 'skip', now: 1 }))).toBeNull();
  expect(watchedAt(freeBoard('b'))).toBeNull();
  // While a move is looked at, or the player is asked how to go on, and in the game that goes on from there.
  const good = act(act(fresh, { type: 'move', uci: 'd2d4', now: 1, weigh: true }), { type: 'weighed', chances: { before: 50, best: 60, after: 50 }, now: 2 });
  expect(watchedAt(good)).toBeNull();
  const kept = act(good, { type: 'keep', now: 3 });
  expect(watchedAt(kept)).toBe('s a good');
  expect(watchedAt(playOn(kept, 'g'))).toBeNull();
});
