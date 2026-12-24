/** A note of the encyclopedia with a move to find, which is found on the board beside it. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act } from 'react';

import type { Note } from '@/api/types';

import { playOnBoard, visit } from '../drive/actions';
import { provide } from '../resource';
import { workspace } from '../store/workspace';
import { OneNote } from './encyclopedia/OneNote';
import { UnderPlace } from './Page';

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

test('a move after that is the reader’s own, and goes on in a thread', () => {
  doing(() => playOnBoard('d1d8'));
  doing(() => workspace.change((board) => ({ ...board, line: { ...board.line, cursor: 0 } })));
  doing(() => playOnBoard('d1d5'));
  expect(workspace.get().library).toBeNull();
});
