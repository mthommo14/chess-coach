/** The chart of accuracy, in a document: a pointer, a finger and the keys go from game to game. */
import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import { api } from '@/api/client';
import type { Job, ProgressGame, ProgressReport } from '@/api/types';

import { followJob } from '../jobs';
import { provide } from '../resource';
import { Progress } from './Progress';
import { AccuracyChart, Legend } from './progress/AccuracyChart';
import { Stricter } from './progress/Stricter';
import { isTold } from './progress/told';
import { STRICTER } from './progress/words';

const outcomes = ['won', 'lost', 'drew'] as const;
const some = (count: number): readonly ProgressGame[] => Array.from({ length: count }, (_, at) => ({ id: `g${at}`, ended_at: `2026-11-${String((at % 28) + 1).padStart(2, '0')}T04:00:00Z`, accuracy: 80 + (at % 10), outcome: outcomes[at % 3]! }));

let drawn: Drawn;
/** A day of another year is said with its year, so the games need a day that they are looked at. */
beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-20T04:00:00Z') });
  window.localStorage.clear();
});
afterEach(() => {
  drawn.end();
  jest.useRealTimers();
});

function chart(count: number, shown: string | null = null) {
  const pointed: string[] = [];
  const opened: string[] = [];
  drawn = draw(<AccuracyChart games={some(count)} each={20} shown={shown} onPoint={(id) => pointed.push(id)} onOpen={(id) => opened.push(id)} />);
  const plot = drawn.box.querySelector<HTMLElement>('.plot')!;
  plot.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 200, right: 400, bottom: 200, x: 0, y: 0, toJSON: () => null });
  const pointer = (type: string, x: number, by: string) => doing(() => plot.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 100 }), { pointerType: by })));
  return { plot, pointer, pointed, opened, rest: () => doing(() => jest.advanceTimersByTime(200)) };
}

test('each game has a mark of its own, and the average begins with twenty of them', () => {
  chart(19);
  expect(['.plot .won', '.plot .lost', '.plot .drew'].map((one) => drawn.box.querySelectorAll(one).length)).toEqual([7, 6, 6]);
  expect(drawn.box.querySelector('.average')).toBeNull();
  drawn.end();
  chart(24);
  expect(drawn.box.querySelectorAll('.average')).toHaveLength(1);
  expect(drawn.box.querySelector('.now')).not.toBeNull();
});

test('the arrow keys go from game to game, say each, and open it', () => {
  const { plot, pointed, opened, rest } = chart(24);
  doing(() => plot.focus());
  press('ArrowLeft');
  press('ArrowLeft');
  rest();
  expect(pointed).toEqual(['g21']);
  // A day of another year is said with its year.
  expect(plot.getAttribute('aria-valuetext')).toMatch(/^Won, 22 November(?: 2026)?, accuracy 81$/);
  press('Enter');
  expect(opened).toEqual(['g21']);
});

test('they begin at the game that is on the board', () => {
  const { plot, pointed, rest } = chart(24, 'g5');
  expect(plot.getAttribute('aria-valuenow')).toBe('6');
  press('ArrowRight', {}, plot);
  rest();
  expect(pointed).toEqual(['g6']);
});

test('a mouse opens the game it points at, and a finger only looks at it', () => {
  const { plot, pointer, pointed, opened, rest } = chart(10);
  const click = () => doing(() => plot.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  pointer('pointermove', 100, 'mouse');
  pointer('pointermove', 380, 'mouse');
  rest();
  expect(pointed).toEqual(['g9']);
  click();
  expect(opened).toEqual(['g9']);
  pointer('pointerdown', 20, 'touch');
  click();
  rest();
  expect(pointed.at(-1)).toBe('g0');
  expect(opened).toEqual(['g9']);
  // What opens it is under the picture.
  doing(() => drawn.box.querySelector<HTMLElement>('.of-phone button')!.click());
  expect(opened).toEqual(['g9', 'g0']);
});

test('a game that lies under the picture is an arrow at its edge, and still says its number', () => {
  const games = [...some(9), { id: 'bad', ended_at: '2026-11-20T04:00:00Z', accuracy: 12, outcome: 'lost' as const }];
  drawn = draw(<><Legend outcomes={new Set(outcomes)} under={40} /><AccuracyChart games={games} each={20} shown="bad" onPoint={() => {}} onOpen={() => {}} /></>);
  expect(drawn.box.querySelectorAll('.plot path.lost')).toHaveLength(1);
  expect(drawn.box.querySelector('.plot path.lost')!.parentElement!.getAttribute('y')).toBe('100%');
  expect(drawn.box.querySelector('.plot')!.getAttribute('aria-valuetext')).toBe('Lost, 20 November, accuracy 12');
  expect(drawn.box.querySelector('.legend')!.textContent).toContain('Under 40');
});

test('that accuracy is counted more strictly is said until it is put away', () => {
  drawn = draw(<Stricter />);
  expect(drawn.box.textContent).toContain(STRICTER);
  expect(isTold()).toBe(false);
  doing(() => drawn.box.querySelector('button')!.click());
  expect(drawn.box.textContent).toBe('');
  drawn.end();
  drawn = draw(<Stricter />);
  expect(drawn.box.textContent).toBe('');
});

test('nobody is told that after the last day of March 2027, by the day where they are', () => {
  jest.setSystemTime(new Date(2027, 2, 31, 23, 59));
  drawn = draw(<Stricter />);
  expect(drawn.box.textContent).toContain(STRICTER);
  drawn.end();
  jest.setSystemTime(new Date(2027, 3, 1));
  drawn = draw(<Stricter />);
  expect(drawn.box.textContent).toBe('');
});

test('one game is a dot in the middle', () => {
  chart(1);
  expect(drawn.box.querySelector('.plot .won')?.getAttribute('cx')).toBe('50%');
});

test('when the first look at their games has failed, trying again and looking for new ones ask for the first games once more', () => {
  jest.spyOn(api, 'trainingStarts').mockReturnValue(new Promise<never>(() => undefined));
  const start = jest.spyOn(api, 'startJob').mockReturnValue(new Promise<never>(() => undefined));
  const report = { analysed_games: 0, games_needed: 20, time_class: 'rapid', mistakes: [], games: [], beginnings: [], over_time: { games_each: 20, blocks: [], change: null }, lost_in: { games: 0, parts: [] }, puzzles: { tried: 0, themes: [] }, trend: null };
  provide('progress', report as unknown as ProgressReport);
  provide('player', { name: 'Alex', site: 'chess.com', username: 'example_player', games: 0, analysed_games: 0, level: { name: 'new' } });
  provide('games:newest', { games: [], total: 0 });
  drawn = draw(<div className="scroll"><Progress /></div>);
  doing(() => followJob({ id: 'j1', kind: 'first', status: 'failed', error: 'Chess.com does not answer.', step: null, done: 0, total: 0 } as unknown as Job));
  expect(drawn.box.textContent).toContain('Chess.com does not answer.');
  for (const words of ['Try again', 'Look for new games']) doing(() => [...drawn.box.querySelectorAll<HTMLElement>('button')].find((one) => one.textContent === words)!.click());
  expect(start.mock.calls).toEqual([[{ kind: 'first' }], [{ kind: 'first' }]]);
});
