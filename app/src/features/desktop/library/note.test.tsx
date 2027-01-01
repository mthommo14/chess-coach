/** A note of the encyclopedia with a move to find, which is found on the board beside it. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act } from 'react';

import type { Note } from '@/api/types';

import { playOnBoard, visit } from '../drive/actions';
import { provide } from '../resource';
import { shownFen } from '../store/line';
import { workspace } from '../store/workspace';
import { OneNote } from './encyclopedia/OneNote';
import { UnderPlace } from './Page';
import { HowMenu } from './teach';

const ID = 'tactics/back-rank';
const NOTE = {
  id: ID, title: 'Back-rank mates', about: 'A king shut in by its own pawns.', text: 'A king shut in by its own pawns.', level: 'all', has_board: true, game: null, practise: null,
  related: [], lessons: [], puzzles: [], games: [],
  boards: [{
    start_fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', orientation: 'white', text: 'The pawns take every escape square.', name: null, question: null, verdict: null,
    moves: [{ uci: 'd1d8', san: 'Rd8#' }], answer: { uci: 'd1d8', san: 'Rd8#' }, as_good: [],
  }],
} as unknown as Note;

let drawn: Drawn;
let under: HTMLElement;
beforeEach(async () => {
  jest.useFakeTimers();
  globalThis.fetch = () => new Promise(() => undefined);
  provide(`note:${ID}`, NOTE);
  under = document.body.appendChild(document.createElement('div'));
  doing(() => visit('encyclopedia', ID));
  await act(async () => void (drawn = draw(<UnderPlace value={under}><OneNote id={ID} /></UnderPlace>)));
});
afterEach(() => {
  drawn.end();
  under.remove();
  jest.useRealTimers();
});

test('a move to find is played on the board, and the reader stays on the page, which says whether it was the one', () => {
  expect(under.textContent).toContain('Play it on the board.');
  expect(drawn.box.textContent).not.toContain('escape square');
  doing(() => playOnBoard('d1d5'));
  expect(under.textContent).toContain('Not that one.');
  doing(() => playOnBoard('d1d8'));
  expect(under.textContent).toContain('The pawns take every escape square.');
  expect(drawn.box.textContent).toContain('The pawns take every escape square.');
  expect(workspace.get()).toMatchObject({ library: 'encyclopedia', at: ID });
});

test('another mate is as good, and under the board the words are about the move that was played', async () => {
  const two = 'tactics/two-mates';
  const [board] = NOTE.boards;
  provide(`note:${two}`, { ...NOTE, id: two, boards: [{ ...board!, start_fen: '6k1/5ppp/8/8/8/8/5PPP/3RR1K1 w - - 0 1', as_good: [{ uci: 'e1e8', san: 'Re8#' }] }] });
  doing(() => visit('encyclopedia', two));
  await act(async () => drawn.again(<UnderPlace value={under}><OneNote key={two} id={two} /></UnderPlace>));
  doing(() => playOnBoard('e1e8'));
  expect(under.textContent).toContain('Re8# is just as good. This note has Rd8#.');
  expect(under.textContent).not.toContain('escape square');
});

test('a move of the note is the one that is shown after another as good was played, from the figure and from the words', async () => {
  const two = 'games/two-mates';
  const [board] = NOTE.boards;
  const mate = { ...board!, start_fen: '6k1/5ppp/8/8/8/8/5PPP/3RR1K1 w - - 0 1', as_good: [{ uci: 'e1e8', san: 'Re8#' }] };
  const queen = { ...board!, start_fen: '7k/8/6K1/8/8/8/8/Q7 w - - 0 1', text: 'The queen comes down.', moves: [{ uci: 'a1a8', san: 'Qa8#' }], answer: null };
  provide(`note:${two}`, { ...NOTE, id: two, text: 'It ends with 1.Rd8#.', boards: [mate, queen] });
  doing(() => visit('encyclopedia', two));
  await act(async () => drawn.again(<UnderPlace value={under}><OneNote key={two} id={two} /></UnderPlace>));
  const placed = () => shownFen(workspace.onShow()).split(' ')[0];
  const figures = () => [...drawn.box.querySelectorAll<HTMLElement>('.figure')];
  const press = (place: Element, move: string) => doing(() => [...place.querySelectorAll('button')].find((one) => one.textContent?.endsWith(move))!.click());

  doing(() => playOnBoard('e1e8'));
  expect(placed()).toBe('4R1k1/5ppp/8/8/8/8/5PPP/3R2K1');
  press(figures()[0]!, 'Rd8#');
  expect(placed()).toBe('3R2k1/5ppp/8/8/8/8/5PPP/4R1K1');

  // It is shown on its own board, also when another one of the note is in front.
  press(figures()[1]!, 'Qa8#');
  expect(placed()).toBe('Q6k/8/6K1/8/8/8/8/8');
  press(drawn.box.querySelector('.opens')!, 'Rd8#');
  expect(placed()).toBe('3R2k1/5ppp/8/8/8/8/5PPP/4R1K1');
  expect(figures().map((one) => one.classList.contains('now'))).toEqual([true, false]);
});

test('a lesson about it asks on the page how it should go, and only then begins a thread, with its position on the board', () => {
  // jsdom has no popovers, so the menu is always in the page here.
  Object.assign(HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined });
  const menu = draw(<HowMenu />);
  const learn = [...under.querySelectorAll('button')].find((one) => one.textContent === 'Teach me this')!;
  expect(menu.box.querySelector('[role=menu]')!.id).toBe(learn.getAttribute('popovertarget'));
  doing(() => learn.click());
  expect(workspace.get()).toMatchObject({ library: 'encyclopedia', at: ID });
  const ways = [...menu.box.querySelectorAll<HTMLElement>('[role=menuitem]')];
  expect(ways.map((one) => one.textContent)).toEqual(['Walk through it together', 'Let me play the moves', 'Play it for me']);
  doing(() => ways[1]!.click());
  expect(workspace.get().library).toBeNull();
  expect(workspace.active().asked).toBe('Teach me this: Back-rank mates');
  expect(shownFen(workspace.onShow())).toBe(NOTE.boards[0]!.start_fen);
  menu.end();
});

test('a note of words alone lets go of the board of the place before it, which is about something else', () => {
  const words = 'tactics/hanging-pieces';
  provide(`note:${words}`, { ...NOTE, id: words, title: 'Loose and hanging pieces', has_board: false, boards: [] });
  expect(workspace.get().look?.boards).toHaveLength(1);
  doing(() => visit('encyclopedia', words));
  drawn.again(<UnderPlace value={under}><OneNote key={words} id={words} /></UnderPlace>);
  expect(workspace.get().look).toBeNull();
});

test('a move after that is the reader’s own, and goes on in a thread', () => {
  doing(() => playOnBoard('d1d8'));
  doing(() => workspace.change((board) => ({ ...board, line: { ...board.line, cursor: 0 } })));
  doing(() => playOnBoard('d1d5'));
  expect(workspace.get().library).toBeNull();
});
