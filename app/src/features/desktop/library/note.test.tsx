/** A note of the encyclopedia with a move to find, which is found on the board beside it. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act } from 'react';

import type { Note } from '@/api/types';

import { ask, playOnBoard, visit, write } from '../drive/actions';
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
    moves: [{ uci: 'd1d8', san: 'Rd8#' }], answer: { uci: 'd1d8', san: 'Rd8#' },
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

const toWordsAlone = () => {
  const words = 'tactics/hanging-pieces';
  provide(`note:${words}`, { ...NOTE, id: words, title: 'Loose and hanging pieces', has_board: false, boards: [] });
  doing(() => visit('encyclopedia', words));
  drawn.again(<UnderPlace value={under}><OneNote key={words} id={words} /></UnderPlace>);
};

test('a note of words alone lets go of the board of the place before it, which is about something else', () => {
  expect(workspace.get().look?.boards).toHaveLength(1);
  toWordsAlone();
  expect(workspace.get().look).toBeNull();
});

describe('a question that is half written on the page', () => {
  const HALF = 'And what if he';

  test.each([
    ['Back-rank mates', () => undefined],
    ['Loose and hanging pieces', toWordsAlone],
  ])('is still there after the button of the note has asked another one: %s', async (title, goes) => {
    goes();
    doing(() => write(HALF));
    const button = [...drawn.box.querySelectorAll('button')].find((one) => one.textContent === 'Ask the coach')!;
    await act(async () => button.click());
    expect(workspace.active()).toMatchObject({ asked: `Tell me more about this: ${title}`, draft: '' });
    expect(workspace.get()).toMatchObject({ library: null, draft: HALF });
  });

  test('is gone from it once it is the one that is asked', async () => {
    toWordsAlone();
    doing(() => write(`${HALF} `));
    await act(async () => void ask(`${HALF} `));
    expect(workspace.active()).toMatchObject({ asked: HALF, draft: '' });
    expect(workspace.get()).toMatchObject({ library: null, draft: '' });
  });
});

test('a move after that is the reader’s own, and goes on in a thread', () => {
  doing(() => playOnBoard('d1d8'));
  doing(() => workspace.change((board) => ({ ...board, line: { ...board.line, cursor: 0 } })));
  doing(() => playOnBoard('d1d5'));
  expect(workspace.get().library).toBeNull();
});
