import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import type { BoardState, Puzzle, PuzzleSet } from '@/api/types';
import { playUci } from '@/features/puzzle/puzzleMachine';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import { setPen, usePen } from '../board/pen';
import { move } from '../store/moves';
import { titleOf } from '../store/names';
import { actOnPuzzle, setBoard, setLoaded } from '../store/subjects';
import { useThread, workspace } from '../store/workspace';
import { Coach, More } from './Coach';

const had = window.matchMedia;
/** A screen that is touched, or one with a mouse. */
const pointer = (coarse: boolean) => (window.matchMedia = ((query: string) => ({ matches: coarse === query.includes('coarse') })) as unknown as typeof window.matchMedia);

let page: Drawn;
beforeAll(() => {
  HTMLElement.prototype.hidePopover = () => undefined;
});
afterEach(() => {
  page.end();
  window.matchMedia = had;
  doing(() => setPen(false));
});

const Pen = () => <output>{String(usePen())}</output>;
const menu = (phone: boolean) => {
  page = draw(<><More thread={workspace.active()} phone={phone} onRename={() => undefined} /><Pen /></>);
  return [...page.box.querySelectorAll<HTMLElement>('[role^=menuitem]')];
};

test('on a phone a finger can begin to draw from the menu of the sheet, whatever the bar has room for', () => {
  pointer(true);
  const [first] = menu(true);
  expect([first!.textContent, page.box.querySelector('output')!.textContent]).toEqual(['Draw on the board', 'false']);
  doing(() => first!.click());
  expect(page.box.querySelector('output')!.textContent).toBe('true');
});

test('and it is not there on a table, which has the pencil, or for a mouse, which has its right button', () => {
  pointer(true);
  expect(menu(false).map((one) => one.textContent)).not.toContain('Draw on the board');
  page.end();
  pointer(false);
  expect(menu(true).map((one) => one.textContent)).not.toContain('Draw on the board');
});

describe('the sheet of a phone', () => {
  const lies = { hold: 'phone', side: 'r', away: false, up: true, onUp: () => undefined, typing: false, scored: false, moves: false, onMoves: () => undefined } as const;
  const Sheet = () => <Coach title={titleOf(useThread())} lies={lies} />;
  const open = () => (page = draw(<Sheet />));
  beforeEach(() => {
    jest.useFakeTimers();
    pointer(true);
    Object.assign(window, { visualViewport: null });
    Object.assign(globalThis, {
      // The listeners of jsdom take only jsdom's own.
      AbortController: window.AbortController,
      ResizeObserver: class {
        observe() {}
        disconnect() {}
      },
    });
    jest.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => undefined));
  });
  afterEach(() => jest.useRealTimers());

  test('the field for a name closes with Enter, and the tabs are there again', () => {
    doing(() => workspace.change((board) => move(board, 'e2e4', 0)));
    open();
    const field = () => page.box.querySelector<HTMLInputElement>('[aria-label="Name of this thread"]');
    const tabs = () => [...page.box.querySelectorAll('.tab')].map((tab) => tab.textContent);
    for (const name of ['Train game', 'Another name']) {
      doing(() => [...page.box.querySelectorAll<HTMLElement>('[role^=menuitem]')].find((one) => one.textContent === 'Rename')!.click());
      expect(tabs()).toEqual([]);
      field()!.value = name;
      press('Enter', {}, field()!);
      expect(field()).toBeNull();
      expect(tabs()).toEqual(['Coach', 'Moves']);
      expect(workspace.active().name).toBe(name);
    }
  });

  test('what was asked about a mistake keeps its answer back while the puzzle on the board is that mistake', () => {
    const puzzle = (fixtures as unknown as Puzzle[]).find(({ id }) => id === 'mine:143211223344:21:missed_chance')!;
    const set = { id: 's1', title: 'My games', count: 1, attempted: 0, puzzles: [puzzle] } as unknown as PuzzleSet;
    const board = { fen: playUci(puzzle.fen, puzzle.played!.uci)!.fen, puzzle: null } as unknown as BoardState;
    doing(() =>
      workspace.changeThread((thread) => ({
        ...thread,
        boards: [setLoaded(setBoard(thread.active, 's1'), set, EMPTY_PROGRESS, 0)],
        chat: {
          ...thread.chat,
          items: [
            { kind: 'user', id: 'u', text: 'Why is 11.c3 bad?', createdAt: '', board },
            { kind: 'assistant', id: 'a', parts: [{ kind: 'text', id: 't', text: 'The knight had a fork.' }], createdAt: '', status: 'done' },
          ],
        },
      })),
    );
    open();
    const talk = () => page.box.querySelector('.talk')!.textContent;
    expect(talk()).toContain('The answer is hidden until you solve this puzzle.');
    expect(talk()).not.toContain('The knight had a fork.');
    doing(() => workspace.change((now) => actOnPuzzle(now, { type: 'skip', now: 0 })));
    expect(talk()).toContain('The knight had a fork.');
  });
});
