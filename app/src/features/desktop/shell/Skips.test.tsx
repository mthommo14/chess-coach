import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import { useFocusKept } from './Skips';

/** A board with the button that brings another one, which goes away with the board that it belongs to. */
function Board({ id, onNext }: { readonly id: string; readonly onNext: () => void }) {
  return (
    <main id="board" {...useFocusKept(id)}>
      <button key={id} type="button" onClick={onNext}>Next</button>
      <div data-square="a1" tabIndex={0} />
    </main>
  );
}

let page: Drawn;
afterEach(() => page.end());

const nothing = () => undefined;
function next(how: () => void) {
  page = draw(<Board id="one" onNext={nothing} />);
  doing(() => page.box.querySelector('button')!.focus());
  how();
  page.again(<Board id="two" onNext={nothing} />);
  return document.activeElement as HTMLElement;
}

test('whoever used a key is at a square of the board that comes', () => {
  expect(next(() => press('Enter')).dataset.square).toBe('a1');
});

test('whoever used a mouse or a finger is at the whole board, where the arrow keys go along the moves', () => {
  expect(next(() => {
    press('Enter');
    doing(() => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
  }).id).toBe('board');
});
