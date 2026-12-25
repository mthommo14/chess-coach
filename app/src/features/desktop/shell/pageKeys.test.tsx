/** Enter with the focus on nothing in particular: it goes on with what is in sight, and never with what lies under a page. */
import { draw, press, type Drawn } from '../../../../dev/fake-page';

import { Chances } from '../board/Chances';
import { START_FEN } from '../store/model';
import { positionBoard } from '../store/play';
import { workspace } from '../store/workspace';
import { showToast, toastNow } from '../toast';
import { usePageKeys, type KeyActs } from './pageKeys';

const went = jest.fn();
function App({ covered }: { readonly covered: boolean }) {
  usePageKeys({} as KeyActs);
  return <section inert={covered}><button type="button" data-goes-on onClick={went}>Go on</button></section>;
}

let page: Drawn;
beforeEach(() => went.mockClear());
afterEach(() => page.end());

test('Enter goes on with a new thread', () => {
  page = draw(<App covered={false} />);
  press('Enter');
  expect(went).toHaveBeenCalledTimes(1);
});

test('Enter on a page does not press what lies under the page', () => {
  page = draw(<App covered />);
  press('Enter');
  expect(went).not.toHaveBeenCalled();
});

test('Enter on a move of the scoresheet goes to it, and once it is on the board Enter goes on', () => {
  page = draw(<><App covered={false} /><button type="button" className="ply">Nf3</button></>);
  const move = page.box.querySelector<HTMLButtonElement>('.ply')!;
  move.focus();
  press('Enter');
  expect(went).not.toHaveBeenCalled();
  move.setAttribute('aria-current', 'true');
  press('Enter');
  expect(went).toHaveBeenCalledTimes(1);
});

test('Enter with the focus on the chances beside the board goes on too: there is nothing to press at them', () => {
  page = draw(<><App covered={false} /><Chances near="white" across={false} small={false} /></>);
  page.box.querySelector<HTMLElement>('.chance')!.focus();
  press('Enter');
  expect(went).toHaveBeenCalledTimes(1);
});

test('Ctrl Z takes back what was just done, then what was drawn, the last first, and then it is the browser’s', () => {
  page = draw(<App covered={false} />);
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  const strokes = [{ from: 'f1', to: 'b5', tone: 'neutral' }, { from: 'b5', to: 'c6', tone: 'neutral' }] as const;
  workspace.change(() => ({ ...positionBoard('p', fen), drawn: { fen, strokes } }));
  const undone = jest.fn();
  showToast('The board was deleted.', { action: { label: 'Undo', run: undone } });
  const drawn = () => workspace.onShow().drawn?.strokes.length ?? 0;
  const undo = () => press('z', { ctrlKey: true });
  expect([undo(), undone.mock.calls.length, toastNow(), drawn()]).toEqual([false, 1, null, 2]);
  expect([undo(), drawn()]).toEqual([false, 1]);
  expect([undo(), drawn()]).toEqual([false, 0]);
  expect(undo()).toBe(true);
  // What was drawn on another position is not in sight.
  workspace.change((board) => ({ ...board, drawn: { fen: START_FEN, strokes } }));
  expect([undo(), drawn()]).toEqual([true, 2]);
});
