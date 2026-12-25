import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import { backTo, useFocusKept } from './Skips';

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

const byMouse = () => doing(() => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
beforeEach(byMouse);

test('whoever goes with Tab is at a square of the board that comes', () => {
  expect(next(() => {
    press('Tab');
    press('Enter');
  }).dataset.square).toBe('a1');
});

test('whoever used a mouse, a finger or only a letter is at the whole board, where the arrow keys go along the moves', () => {
  expect(next(() => press('n')).id).toBe('board');
  page.end();
  expect(next(() => {
    press('Tab');
    byMouse();
  }).id).toBe('board');
});

describe('back from what lay over the table', () => {
  const at = () => document.activeElement as HTMLElement;
  const back = (from: Element | null) => {
    doing(() => backTo(from));
    return at();
  };
  const square = () => page.box.querySelector('[data-square]')!;
  beforeEach(() => {
    page = draw(<Board id="one" onNext={nothing} />);
  });

  test('the focus is where it was, also when that was made anew meanwhile', () => {
    press('Escape');
    const button = page.box.querySelector('button')!;
    expect(back(button)).toBe(button);
    page.again(<Board id="two" onNext={nothing} />);
    expect(button.isConnected).toBe(false);
    expect(back(button)).toBe(page.box.querySelector('button'));
  });

  test('whoever was nowhere is at the whole board, and no square has a ring that nobody asked for', () => {
    press('Tab');
    expect(back(document.body).id).toBe('board');
    byMouse();
    press('Escape');
    expect(back(square()).id).toBe('board');
  });

  test('whoever was on a square with the keyboard is there again', () => {
    press('Tab');
    expect(back(square()).dataset.square).toBe('a1');
  });
});
