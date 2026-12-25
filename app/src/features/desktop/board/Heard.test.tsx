/** What a screen reader hears of the board by itself. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { lookAt, playOnBoard } from '../drive/actions';
import { START_FEN } from '../store/model';
import { positionBoard } from '../store/play';
import { useBoard } from '../store/workspace';
import { Heard } from './Stage';

let page: Drawn;
beforeEach(() => {
  globalThis.fetch = () => new Promise(() => undefined);
  page = draw(
    <>
      <section className="leaf"><button type="button">A game</button></section>
      <button type="button" className="else">Back one move</button>
      <OnShow />
    </>,
  );
});
/** Every board has its own. */
function OnShow() {
  return <Heard key={useBoard().id} />;
}
afterEach(() => page.end());
const heard = () => page.box.querySelector('[aria-live="polite"]')?.textContent.trim() ?? null;
const goTo = (what: string) => doing(() => page.box.querySelector<HTMLElement>(what)!.focus());

test('a move is said, and not while somebody goes along a page that the board only follows', () => {
  goTo('.else');
  doing(() => playOnBoard('e2e4'));
  expect(heard()).toBe('You: pawn e4.');
  goTo('.leaf button');
  expect(heard()).toBeNull();
  doing(() => lookAt([positionBoard('of the row', START_FEN)]));
  expect(heard()).toBeNull();
  goTo('.else');
  expect(heard()).not.toBeNull();
});
