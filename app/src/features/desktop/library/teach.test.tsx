/** A lesson that is asked for in the search and at what the coach offers: how it should go is asked there, and nothing begins before. */
import { doing, draw, press, write, type Drawn } from '../../../../dev/fake-page';

import { act } from 'react';

import { api } from '@/api/client';
import type { EncyclopediaFound } from '@/api/types';

import { Choices } from '../coach/Choices';
import { press as pressOffer } from '../coach/doing';
import type { Offers } from '../coach/offers';
import { menu } from '../shell/fold/menu';
import { Search } from '../shell/Search';
import { shownFen } from '../store/line';
import { START_FEN } from '../store/model';
import { positionBoard } from '../store/play';
import { startThread } from '../store/threads';
import { newId, workspace } from '../store/workspace';
import { HOW_MENU, HowMenu } from './teach';

const VIENNA: EncyclopediaFound['openings'][number] = { name: 'Vienna Game', eco: 'C25', moves: [{ uci: 'e2e4', san: 'e4' }, { uci: 'e7e5', san: 'e5' }, { uci: 'b1c3', san: 'Nc3' }] };
const nothing = () => undefined;

let drawn: Drawn;
const begun = jest.fn();
beforeEach(() => {
  jest.useFakeTimers();
  // The page of the tests has no popovers. The small menu is always in it, so opening and closing have nothing to do.
  Object.assign(HTMLElement.prototype, { showPopover: nothing, hidePopover: nothing });
  globalThis.fetch = () => new Promise(() => undefined);
  jest.spyOn(api, 'startWalk').mockImplementation((request) => (begun(request), new Promise(() => undefined)));
});
afterEach(() => {
  drawn.end();
  begun.mockClear();
  jest.useRealTimers();
});

const way = (label: string) => doing(() => [...drawn.box.querySelectorAll<HTMLElement>(`#${HOW_MENU} button`)].find((one) => one.textContent === label)!.click());

test('Enter on an opening in the search asks at its row, and the menu goes when the lesson begins, with its position on the board', async () => {
  globalThis.fetch = async (asked) => (String(asked).includes('q=') && String(asked).includes('encyclopedia') ? Response.json({ openings: [VIENNA], notes: [] }) : new Promise<Response>(() => undefined));
  menu.open('places');
  drawn = draw(<><Search places={[]} typing touch={false} onPaste={nothing} onHome={nothing} onBoards={nothing} /><HowMenu /></>);
  write(drawn.box.querySelector('input')!, 'teach me the vienna');
  await act(async () => void (await jest.advanceTimersByTimeAsync(400)));
  const row = [...drawn.box.querySelectorAll('[role=option]')].find((one) => one.textContent.includes('Teach me the Vienna Game'))!;
  expect(row.getAttribute('popovertarget')).toBe(HOW_MENU);

  const before = workspace.active().id;
  press('Enter');
  expect(menu.now()).not.toBeNull();
  expect(workspace.active().id).toBe(before);
  expect(begun).not.toHaveBeenCalled();

  way('Let me play the moves');
  expect(menu.now()).toBeNull();
  expect(workspace.active().asked).toBe('Teach me the Vienna Game');
  expect(begun).toHaveBeenCalledWith(expect.objectContaining({ opening: 'Vienna Game', how: 'you_play' }));
  expect(shownFen(workspace.onShow())).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 1 2');
});

test('what the coach offers asks at its button, by its number as by a press, and nothing looks chosen before the lesson begins', () => {
  const ROOKS = '8/8/8/3k4/8/3K4/3R4/8 w - - 0 1';
  const board = positionBoard(newId(), ROOKS, { orientation: 'black', side: 'white' });
  workspace.update((space) => startThread(space, 'ends', { boards: [board], active: board.id }, 0));
  const here = workspace.active().id;
  const offers: Offers = { prompt: null, options: [{ label: 'Teach me this', message: 'Teach me this', detail: null, start: null, act: { kind: 'teach', note: 'endgames/rook', title: 'The rook' } }] };
  const at: Element[] = [];
  drawn = draw(
    <>
      <Choices
        own
        choices={offers}
        opens={() => HOW_MENU}
        onChoose={(offer, button) => {
          at.push(button);
          pressOffer(offer, button);
        }}
      />
      <HowMenu />
    </>,
  );
  const button = drawn.box.querySelector('.opt')!;
  press('1', { code: 'Digit1' });
  expect(at).toEqual([button]);
  expect(button.getAttribute('popovertarget')).toBe(HOW_MENU);
  expect(button.classList.contains('pressed')).toBe(false);
  expect(workspace.active().id).toBe(here);

  way('Play it for me');
  expect(workspace.active().asked).toBe('Teach me the rook');
  expect(begun).toHaveBeenCalledWith(expect.objectContaining({ note: 'endgames/rook', how: 'watch' }));
  // The position it was asked about stays on the board until the first step comes.
  expect([shownFen(workspace.onShow()), workspace.onShow().orientation]).toEqual([ROOKS, 'black']);
  expect(shownFen(workspace.onShow())).not.toBe(START_FEN);
});
