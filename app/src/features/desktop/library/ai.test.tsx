/** What the page of AI games is made of, in a document: the game that goes on, who plays whom, and who leads. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act } from 'react';

import type { AiGame, AiGameRow, AiPlayers } from '@/api/types';

import { visit } from '../drive/actions';
import { provide } from '../resource';
import { workspace } from '../store/workspace';
import { Live, type Judged } from './ai/Live';
import { Standings } from './ai/Standings';
import { Start } from './ai/Start';
import { standingsOf } from './ai/words';
import { AiGames } from './AiGames';

const side = (id: string, name: string) => ({ id, name, accuracy: 90, labels: {}, refused: 0 });
const [OPUS, FISH] = [side('claude-a', 'Opus 5.6'), side('stockfish-3', 'Stockfish, step 3')];
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

let drawn: Drawn;
beforeEach(() => jest.useFakeTimers({ now: Date.parse('2026-12-24T10:00:23Z') }));
afterEach(() => {
  drawn.end();
  jest.useRealTimers();
});
const text = (what: string) => drawn.box.querySelector(what)?.textContent;

describe('the game that goes on', () => {
  const game = {
    white: OPUS, black: FISH, start_fen: START,
    moves: [{ san: 'e4', said: 'It takes the middle.', seconds: 12 }, { san: 'e5', said: null, seconds: 0.4 }],
    thinking: { color: 'white', since: '2026-12-24T10:00:00Z' },
  } as unknown as AiGame;
  const live = (judged: Judged | null) => {
    drawn = draw(<Live game={game} judged={judged} current onOpen={() => undefined} onPoint={() => undefined} />);
  };

  test('counts the seconds of the side that thinks, and says what each played and why', () => {
    live({ cp: 150 });
    const [black, white] = drawn.box.querySelectorAll('.side-of');
    expect(white!.textContent).toContain('0:23');
    expect(white!.textContent).toContain('It takes the middle.');
    expect(black!.textContent).toContain('at once');
    doing(() => jest.advanceTimersByTime(2000));
    expect(white!.textContent).toContain('0:25');
  });
  test('shows the chance of each side at its own end, or no bar at all', () => {
    live({ cp: 150 });
    expect([text('.stands [data-side="white"]'), text('.stands [data-side="black"]')]).toEqual(['63%', '37%']);
    drawn.end();
    live(null);
    expect(drawn.box.querySelector('.stands')).toBeNull();
  });
  test('keeps the place of the bar while Stockfish has not looked', () => {
    live({ cp: null });
    expect(text('.stands')).toBe('');
    expect(drawn.box.querySelector('.stands .dots')).not.toBeNull();
  });
});

describe('who plays whom', () => {
  const players = (white: string, black: string, can = true) =>
    ({
      can_start: can, why_not: can ? null : 'Claude is not here.', efforts: ['low', 'medium', 'high'],
      players: [{ ...OPUS, kind: 'claude' }, { ...FISH, kind: 'stockfish' }, { id: 'you', name: 'You', kind: 'you' }],
      defaults: { white, black, effort: 'medium', max_moves: 120, max_minutes: 60 },
    }) as unknown as AiPlayers;
  const start = (white: string, black: string, running = false, can = true) => {
    drawn = draw(<Start players={players(white, black, can)} games={[]} asked={null} running={running} main />);
  };
  const begins = () => drawn.box.querySelector<HTMLButtonElement>('.takes > .btn')!;

  test('a model can think longer, and what it takes is said before it begins', () => {
    start('claude-a', 'stockfish-3');
    expect(drawn.box.querySelectorAll('.how-long [role=radio]')).toHaveLength(3);
    expect(text('.takes')).toContain('It uses your Claude plan');
    doing(() => drawn.box.querySelectorAll<HTMLElement>('.how-long [role=radio]')[2]!.click());
    expect(text('.takes')).toContain('more of it the longer they think');
  });
  test('Stockfish against itself has no time to choose, and costs nothing', () => {
    start('stockfish-3', 'stockfish-3');
    expect(drawn.box.querySelector('.how-long')).toBeNull();
    expect(text('.takes')).toContain('it costs nothing');
  });
  test('one game at a time, but the board of the player is always free', () => {
    start('claude-a', 'stockfish-3', true);
    expect(begins().disabled).toBe(true);
    expect(text('.takes > p')).toMatch(/^One game at a time/);
    drawn.end();
    start('you', 'stockfish-3', true);
    expect(begins().disabled).toBe(false);
  });
  test('where none can begin it says why', () => {
    start('claude-a', 'stockfish-3', false, false);
    expect(drawn.box.textContent).toBe('Claude is not here.');
  });
});

test('those with as many points share their place', () => {
  drawn = draw(<Standings standings={standingsOf([{ white: OPUS, black: FISH, result: '1/2-1/2' }])} />);
  expect([...drawn.box.querySelectorAll('tbody td:first-child')].map((cell) => cell.textContent)).toEqual(['1', '1']);
  expect([...drawn.box.querySelectorAll('tbody td:last-child')].map((cell) => cell.textContent)).toEqual(['½', '½']);
});

test('a game that was on the board comes back to it when it is pointed at again, after a new game has taken its place', async () => {
  globalThis.fetch = () => new Promise(() => undefined);
  const row = (id: string, status: AiGameRow['status']) => ({ id, white: OPUS, black: FISH, status, result: status === 'done' ? '1-0' : null, started_at: '2026-12-23T10:00:00Z', plies: 0, board: null, graph: null, turning_move: null, reviewed: 0, start_fen: START, thinking: null }) as unknown as AiGameRow;
  const list = (...games: readonly AiGameRow[]) => {
    for (const game of games) provide(`ai-game:${game.id}`, { ...game, moves: [] });
    provide('ai-games', { games, running: null });
  };
  const onBoard = () => workspace.get().look?.boards.at(-1)?.subject;
  const point = (at: number) =>
    act(async () => {
      drawn.box.querySelectorAll<HTMLElement>('[aria-label="Finished"] button')[at]!.focus();
      jest.advanceTimersByTime(100);
    });
  const [first, second] = [row('a1', 'done'), row('a2', 'done')];
  list(first, second);
  provide('ai-players', { can_start: false, why_not: 'Claude is not here.', efforts: [], players: [], defaults: { white: OPUS.id, black: FISH.id, effort: 'medium' } });
  doing(() => visit('ai'));
  await act(async () => void (drawn = draw(<AiGames />)));
  await point(1);
  expect(onBoard()).toMatchObject({ id: 'a2' });
  await act(async () => list(row('a3', 'paused'), first, second));
  expect(onBoard()).toMatchObject({ id: 'a3' });
  await point(1);
  expect(onBoard()).toMatchObject({ id: 'a2' });
  workspace.keepNow();
});

test('Enter pressed twice on "Pause it" does not end the game, and no second press of the mouse does', async () => {
  const sent: string[] = [];
  globalThis.fetch = (url) => {
    sent.push(String(url));
    return new Promise(() => undefined);
  };
  const game = (status: AiGameRow['status']) => ({ id: 'b1', white: OPUS, black: FISH, status, result: null, started_at: '2026-12-24T09:50:00Z', plies: 0, board: null, graph: null, turning_move: null, reviewed: 0, start_fen: START, thinking: null, moves: [] }) as unknown as AiGameRow;
  const list = (one: AiGameRow) => {
    provide('ai-game:b1', one);
    provide('ai-games', { games: [one], running: one.status === 'playing' ? one.id : null });
  };
  provide('ai-players', { can_start: false, why_not: 'Claude is not here.', efforts: [], players: [], defaults: { white: OPUS.id, black: FISH.id, effort: 'medium' } });
  list(game('playing'));
  doing(() => visit('ai'));
  await act(async () => void (drawn = draw(<AiGames />)));
  const button = (name: string) => [...drawn.box.querySelectorAll('button')].find((one) => one.textContent === name);
  doing(() => button('Pause it')!.focus());
  await act(async () => button('Pause it')!.click());
  expect(sent.filter((url) => url.endsWith('/pause'))).toHaveLength(1);
  await act(async () => list(game('paused')));
  expect(document.activeElement?.textContent).toBe('Go on');
  await act(async () => void button('End it')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })));
  expect(sent.filter((url) => url.endsWith('/stop'))).toEqual([]);
  await act(async () => button('End it')!.click());
  expect(sent.filter((url) => url.endsWith('/stop'))).toHaveLength(1);
  workspace.keepNow();
});
