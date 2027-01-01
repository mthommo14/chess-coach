import { api } from '@/api/client';
import type { PlayerDetails } from '@/api/types';

import { isYours, readingItem, SUITS, suits } from '../shell/first/told';
import { move } from '../store/moves';
import { setBoard } from '../store/subjects';
import { boardOnShow, changeBoard, changeThread, newWorkspace, openSubject, threadOf } from '../store/threads';
import type { Workspace } from '../store/model';
import { workspace } from '../store/workspace';
import { hideToast } from '../toast';
import { beginIn, isVacant, vacated } from './begins';

const NOW = 1_000_000;
const FETCHED = { since: null, games: 0, asleep: false, today: '2026-12-27' };
/** A first thread in which only the app has said something, with its answers. */
const asked = changeThread(newWorkspace('t1', 'b1', NOW), 't1', (thread) => ({
  ...thread,
  chat: { ...thread.chat, items: [{ ...readingItem(FETCHED, SUITS, false), local: 0 }] },
  choices: suits('club'),
}));
const thread = (space: Workspace) => threadOf(space, 't1')!;
const puzzles = setBoard('b2', 's1', 'Forks');

describe('where something begins', () => {
  it('is the thread of the question, while nothing else is in it', () => {
    expect(isVacant(thread(asked))).toBe(true);
    const after = openSubject(vacated(asked, 't1'), 't2', [puzzles], NOW);
    expect(after.threads).toHaveLength(1);
    expect(boardOnShow(after).subject.kind).toBe('puzzles');
    expect(thread(after)).toMatchObject({ choices: null, chat: { items: [] } });
  });

  it('is a thread of its own once a move was made there', () => {
    const moved = changeBoard(asked, 'b1', (board) => move(board, 'e2e4', NOW));
    expect(isVacant(thread(moved))).toBe(false);
    expect(vacated(moved, 't1')).toBe(moved);
    expect(openSubject(vacated(moved, 't1'), 't2', [puzzles], NOW).threads).toHaveLength(2);
  });

  it('is a thread of its own once the coach has answered there', () => {
    const answered = changeThread(asked, 't1', (now) => ({ ...now, chat: { ...now.chat, items: [readingItem(FETCHED, SUITS, false)] } }));
    expect(vacated(answered, 't1')).toBe(answered);
    const known = changeThread(asked, 't1', (now) => ({ ...now, chat: { ...now.chat, sessionId: 'chat-1' } }));
    expect(vacated(known, 't1')).toBe(known);
  });

  it('is nowhere for a thread that is closed', () => {
    expect(vacated(asked, 'gone')).toBe(asked);
  });
});

describe('an account that is linked later in a talk', () => {
  afterAll(() => {
    workspace.keepNow();
    hideToast();
  });

  it('has the newest 20 games looked at, without a question about the number', async () => {
    const linked = { site: 'chess.com', username: 'example_player', time_zone: 'Australia/Perth', since: null, games_asked: 20, games: 0, job: null } as unknown as PlayerDetails;
    const change = jest.spyOn(api, 'changePlayer').mockResolvedValue(linked);
    const { choices } = isYours({ site: 'chess.com', username: 'example_player', why: 'away' }, []);
    const { id } = workspace.active();
    await beginIn(id, choices.options[0]!, choices);
    expect(change.mock.calls).toEqual([[{ site: 'chess.com', username: 'example_player', games_asked: 20 }]]);
    const { chat, choices: asked } = workspace.active();
    expect(asked).toBeNull();
    expect(chat.items.at(-1)).toMatchObject({ kind: 'assistant', parts: [{ kind: 'text', text: 'I am fetching your games. The first ones are ready in a few minutes, and I carry on if you close the page.' }, { label: 'Fetching your games' }] });
  });
});
