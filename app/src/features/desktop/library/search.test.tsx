/** The search of the encyclopedia, for somebody who begins to type before its notes are here. */
import { doing, draw, write, type Drawn } from '../../../../dev/fake-page';

import { act } from 'react';

import { visit } from '../drive/actions';
import { provide } from '../resource';
import { workspace } from '../store/workspace';
import { Encyclopedia } from './Encyclopedia';
import { Opening } from './Page';

const VIENNA = { id: 'openings/vienna', topic: 'openings', title: 'The Vienna Game', about: 'The knight comes out first.', level: 'club', has_board: true, board: { fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', orientation: 'white', last_move: null } };
const BOOK = { count: 1, topics: [{ id: 'openings', title: 'Openings', about: 'Ideas.', notes: [VIENNA] }] };
const met = (id: string) => ({ id, opening: 'Vienna Game: Falkbeer Variation', yours: true, outcome: 'won', opponent: 'Alex', players: null, color: 'white', board: null });

let drawn: Drawn;
beforeEach(() => {
  globalThis.fetch = () => new Promise(() => undefined);
});
afterEach(() => {
  drawn.end();
  workspace.keepNow();
});

const nextFrame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
const field = () => drawn.box.querySelector<HTMLInputElement>('[role=searchbox]')!;

test('the field keeps the focus and what is typed into it when they come', async () => {
  doing(() => visit('encyclopedia'));
  drawn = draw(<Opening><Encyclopedia /></Opening>);
  await nextFrame();
  const typing = field();
  doing(() => typing.focus());
  await act(async () => {
    provide('player', { level: { name: 'club' } });
    provide('path', { steps: [], taught: [], now: null });
    provide('games:newest', { games: [met('g1'), met('g2')] });
    provide('encyclopedia', BOOK);
  });
  expect(drawn.box.textContent).toContain('The Vienna Game');
  expect(document.activeElement).toBe(typing);
  write(typing, 'cas');
  expect(field()).toBe(typing);
  expect(typing.value).toBe('cas');
});
