import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act } from 'react';

import { hideToast, toastNow } from '../toast';
import { Code } from './Code';

const FEN = '8/8/8/8/8/8/4P3/K6k w - - 0 1';
const button = ({ box }: Drawn) => box.querySelector('button')!;
const pressed = async (drawn: Drawn) => {
  button(drawn).focus();
  doing(() => button(drawn).click());
  await act(async () => undefined);
};

/** What the browser has for a page: its clipboard, and the way there was before that. */
function browser({ clipboard, copies }: { readonly clipboard?: (text: string) => Promise<void>; readonly copies: boolean }) {
  const taken: string[] = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard && { writeText: clipboard } });
  document.execCommand = () => {
    const field = document.querySelector('textarea')!;
    if (copies) taken.push(field.value.slice(field.selectionStart, field.selectionEnd));
    return copies;
  };
  return taken;
}

let drawn: Drawn;
beforeEach(() => {
  drawn = draw(<Code text={FEN} />);
});
afterEach(() => {
  drawn.end();
  hideToast();
});

test('it is copied, and the button says so', async () => {
  const write = jest.fn(async () => undefined);
  browser({ clipboard: write, copies: false });
  await pressed(drawn);
  expect(write).toHaveBeenCalledWith(FEN);
  expect(button(drawn).textContent).toBe('Copied');
});

test('a page without https, as on a phone at home, has no clipboard and copies all the same', async () => {
  const taken = browser({ copies: true });
  await pressed(drawn);
  expect(taken).toEqual([FEN]);
  expect(button(drawn).textContent).toBe('Copied');
  // The keyboard is where it was.
  expect(document.activeElement).toBe(button(drawn));
});

test('where nothing helps it says what somebody can do', async () => {
  browser({ copies: false });
  await pressed(drawn);
  expect(button(drawn).textContent).toBe('Copy');
  expect(toastNow()?.text).toBe('The browser did not let me copy it. Select it and copy it yourself.');
});
