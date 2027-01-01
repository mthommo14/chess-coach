import { act } from 'react';

import { draw, press, type Drawn } from '../../../../../dev/fake-page';

import { api } from '@/api/client';
import type { PlayerChange, PlayerDetails } from '@/api/types';

import { provide, useResource } from '../../resource';
import { hideToast } from '../../toast';
import { Known } from './Known';

const player = {
  id: 'main', site: 'chess.com', username: 'example_player', name: 'Alex', time_class: 'rapid', added_here: true,
  level: { name: 'club', source: 'rating', rating: 1134, by_rating: 'club' }, rating: { site: 'chess.com', time_class: 'rapid', value: 1134 },
  games: 412, analysed_games: 230, fetched_at: null, saved: { puzzle_sets: 0, attempts: 0, chats: 0, lessons: 0, notes: 0 }, job: null,
} as unknown as PlayerDetails;

/** What was sent to the server, each with its answer in the test's hand. */
let sent: { readonly change: PlayerChange; readonly answer: () => Promise<void>; readonly refuse: () => Promise<void> }[];
let page: Drawn;

const Page = () => {
  const { data } = useResource('player', () => Promise.resolve(player));
  return data ? <Known player={data} /> : null;
};

beforeEach(() => {
  sent = [];
  let now = player;
  jest.spyOn(api, 'changePlayer').mockImplementation(
    (change) =>
      new Promise((resolve, reject) => {
        sent.push({
          change,
          answer: () => act(async () => resolve((now = { ...now, ...change } as PlayerDetails))),
          refuse: () => act(async () => reject(new Error('The server is not there.'))),
        });
      }),
  );
  provide('player', player);
  page = draw(<Page />);
});
afterEach(() => {
  page.end();
  hideToast();
  jest.restoreAllMocks();
});

const speeds = () => page.box.querySelector('[aria-label="The games that count"]')!;
const speed = (name: string) => [...speeds().children].find((one) => one.textContent === name) as HTMLElement;
const picked = () => speeds().querySelector('[aria-checked="true"]')?.textContent;
const focused = () => document.activeElement?.textContent;
const flush = () => act(async () => undefined);

test('the keyboard stays in the speeds while one of them is saved, and the last one picked is the one that stays', async () => {
  act(() => speed('Rapid').focus());
  press('ArrowRight');
  expect([picked(), focused(), speed('Blitz').matches(':disabled')]).toEqual(['Blitz', 'Blitz', false]);
  press('ArrowRight');
  press('ArrowRight');
  await flush();
  expect([picked(), focused()]).toEqual(['Daily', 'Daily']);
  for (const time_class of ['blitz', 'bullet', 'daily'] as const) {
    // The next one goes out when the one before it is there.
    expect(sent.at(-1)!.change).toEqual({ time_class });
    await sent.at(-1)!.answer();
  }
  expect(sent).toHaveLength(3);
  expect([picked(), focused()]).toEqual(['Daily', 'Daily']);
});

test('a speed that the server does not take is not picked any more', async () => {
  act(() => speed('Rapid').focus());
  press('ArrowRight');
  await flush();
  await sent[0]!.refuse();
  expect(picked()).toBe('Rapid');
});

test('Alt and an arrow are keys of the page, such as the one for the next thread, and change no answer', () => {
  const level = page.box.querySelector<HTMLElement>('[role=radio][aria-checked=true]')!;
  level.focus();
  press('ArrowDown', { altKey: true }, level);
  expect(sent).toEqual([]);
  expect(document.activeElement).toBe(level);
});
