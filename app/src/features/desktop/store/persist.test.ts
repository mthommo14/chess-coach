import type { PuzzleSet, Puzzle } from '@/api/types';
import { chatReducer } from '@/features/chat/chatReducer';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import { makeShow, startShow, tryMove } from './layers';
import { lineFrom } from './line';
import { newTab, newWorkspace, START_FEN, type Tab } from './model';
import { move } from './moves';
import { adopt, follow, indexOf, keptTab, mergeOrder, readIndex, readTab, restore } from './persist';
import { actOnPuzzle, setLoaded, setTab } from './subjects';
import { openTab } from './tabs';

const again = (tab: Tab, elsewhere = false) => readTab(JSON.parse(JSON.stringify(keptTab(tab))), 5, elsewhere);
const play = (id = 'a') => newTab(id, { kind: 'play', label: null });
const game = (): Tab => ({
  ...newTab('g', { kind: 'game', id: '1', speed: 'rapid', outcome: 'lost', ready: true }),
  line: { ...lineFrom(START_FEN, [{ uci: 'e2e4' }, { uci: 'e7e5' }], 'me'), cursor: 1 },
});
const asking = (tab: Tab): Tab => ({
  ...tab,
  chat: {
    sessionId: 's', error: null, turn: { status: 'running', startedAt: '2026-12-22T00:00:00Z', assistantId: 'x' },
    items: [{ kind: 'user', id: 'u', text: 'Why?', createdAt: 'now' }, { kind: 'assistant', id: 'x', parts: [], createdAt: 'now', status: 'streaming' }],
  },
});

describe('after a reload', () => {
  test('a game, a trial and a draft are where they were', () => {
    const tab = { ...tryMove(game(), 'g8f6'), draft: 'why?', opponent: 5 as const };
    expect(again(tab)).toEqual(tab);
  });

  test('a demonstration waits at its step', () => {
    const show = makeShow({ kind: 'why', title: '1.e4', start: START_FEN, steps: [{ uci: 'e2e4', san: 'e4', says: 'x', attacks: [], cp: 20 }] }, true);
    expect(again(startShow(game(), { ...show, at: 1 }))!.show).toEqual({ ...show, at: 1, playing: false });
  });

  test('a half-solved puzzle starts again with what counts against it', () => {
    const puzzle = (fixtures as unknown as Puzzle[]).find((one) => one.id === 'mine:143211223344:21:missed_chance')!;
    const set = { id: 's1', title: '', count: 1, attempted: 0, puzzles: [puzzle] } as unknown as PuzzleSet;
    const opened = actOnPuzzle(setLoaded(setTab('p', 's1'), set, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
    const half = again(move(opened, 'd5c7', 0))!;
    expect(half.line.moves).toEqual([]);
    expect(half.subject).toMatchObject({ session: { puzzle: { phase: 'intro', mistakes: 1 } } });
  });

  test('an answer that was cut off can be asked for again', () => {
    expect(again(asking(play()))!.chat).toMatchObject({ turn: { status: 'idle' }, error: { kind: 'dropped', retryOf: 'u' } });
  });

  test('so can one whose stream the browser ended just before the page went', () => {
    const tab = asking(play());
    const cut = { ...tab, chat: chatReducer(tab.chat, { type: 'stream_closed_early' }) };
    expect(again(cut)!.chat).toEqual(cut.chat);
  });
});

describe('what cannot be read', () => {
  test('is left out, and with nothing left the workspace is fresh', () => {
    for (const bad of [null, 'x', 4, [], {}, { id: 'a' }, { id: 'a', subject: { kind: 'chess960' }, line: game().line }, { ...game(), line: { start: 'nonsense', moves: [] } }]) {
      expect(readTab(bad, 0)).toBeNull();
    }
    expect(readIndex({ version: 9, order: ['a'] })).toBeNull();
    expect(restore(readIndex({ version: 1, order: ['a'] }), () => null, 'fresh').active).toBe('fresh');
  });

  test('is its fallback, field by field', () => {
    const odd = readTab({ ...game(), side: 'green', pane: 7, opponent: 11, lines: 'many', chat: { items: [{ kind: 'user' }, 3] }, show: { steps: 'x' }, trial: 'yes', past: null }, 0)!;
    expect(odd).toMatchObject({ side: 'white', pane: 'tool', opponent: 'near', lines: 1, chat: { items: [] }, show: null, trial: null, past: [] });
  });

  test('moves that are not legal end the line, and the cursor stays inside it', () => {
    const tab = readTab({ ...game(), line: { start: START_FEN, moves: [{ uci: 'e2e4' }, { uci: 'e2e4' }, { uci: '?' }], cursor: 40 } }, 0)!;
    expect(tab.line).toMatchObject({ cursor: 1, moves: [{ san: 'e4' }] });
  });
});

describe('two windows', () => {
  test('a window saves its row with the boards the other has opened', () => {
    expect(mergeOrder(['a', 'b'], ['a'], ['a', 'c'])).toEqual(['a', 'b', 'c']);
    expect(mergeOrder(['a'], ['a', 'b'], ['a', 'b'])).toEqual(['a']);
  });

  test('a window follows what the other opens and closes, and keeps the board on show', () => {
    const space = openTab(openTab(newWorkspace('a'), play('b')), play('c'));
    const next = follow(space, ['a', 'b', 'c'], ['a', 'd'], play);
    expect(next.tabs.map((tab) => tab.id)).toEqual(['a', 'c', 'd']);
    expect(follow(space, ['a', 'b', 'c'], ['a', 'b', 'c'], play)).toBe(space);
  });

  test('an answer being read here is not written over, and one being read there is still going', () => {
    const mine = asking(play());
    expect(adopt(mine, { ...play(), draft: 'x' })).toEqual({ ...mine, draft: 'x' });
    expect(again(asking(play()), true)!.chat.turn.status).toBe('running');
  });

  test('each window opens on its own board', () => {
    const space = openTab(newWorkspace('a'), play('b'));
    expect(restore(indexOf(space), play, 'z').active).toBe('b');
    expect(restore(indexOf(space), play, 'z', 'a').active).toBe('a');
  });
});
