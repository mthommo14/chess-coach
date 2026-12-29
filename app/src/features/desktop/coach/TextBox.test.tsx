import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import { hideToast, toastNow } from '../toast';
import { focusComposer, TextBox } from './TextBox';

let page: Drawn;
afterEach(() => page.end());

const FEN = 'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1';

function written(value: string, more: Partial<Parameters<typeof TextBox>[0]> = {}) {
  const onSend = jest.fn();
  const nothing = () => undefined;
  page = draw(<TextBox {...more} value={value} placeholder="Ask the coach" state="ready" menu={[]} onWrite={nothing} onSend={onSend} onLater={nothing} onStop={nothing} onPaste={() => false} />);
  page.box.querySelector('textarea')!.focus();
  return onSend;
}

test('Enter sends what is written, and with Shift it begins a new line', () => {
  const onSend = written('Why is the bishop better here?');
  expect(press('Enter', { shiftKey: true })).toBe(true);
  expect(onSend).not.toHaveBeenCalled();
  expect(press('Enter')).toBe(false);
  expect(onSend).toHaveBeenCalledTimes(1);
});

test('what was written before the page was closed goes on at its end, and a cursor in the middle stays there', () => {
  written('What about');
  const box = page.box.querySelector('textarea')!;
  box.blur();
  box.setSelectionRange(0, 0);
  focusComposer();
  expect([document.activeElement, box.selectionStart, box.selectionEnd]).toEqual([box, 10, 10]);
  box.blur();
  box.setSelectionRange(4, 4);
  focusComposer();
  expect(box.selectionStart).toBe(4);
});

test('a position that is pasted and cannot be so stays in the text, and it is said why', () => {
  const paste = (text: string) => {
    hideToast();
    const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => text } });
    doing(() => page.box.querySelector('textarea')!.dispatchEvent(event));
    return [event.defaultPrevented, toastNow()?.text];
  };
  written('');
  expect(paste('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1')).toEqual([false, 'Black is in check, so Black has to be the one to move.']);
  expect(paste('Is e4 good?')).toEqual([false, undefined]);
  page.end();
  written('What about ');
  expect(paste('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1')).toEqual([false, undefined]);
});

test('a move that is typed is said on the button before it is played, with the board it leads to', () => {
  const onSend = written('Nf3', { move: 'Nf3', position: { fen: FEN, flip: false, strokes: [] } });
  const send = page.box.querySelector('[type="submit"]')!;
  expect(send.getAttribute('aria-label')).toBe('Play knight f3');
  expect(page.box.querySelectorAll('.goes .small-board')).toHaveLength(1);
  expect(press('Enter')).toBe(false);
  expect(onSend).toHaveBeenCalledTimes(1);
  page.end();
  written('Is this good?');
  expect(page.box.querySelector('[type="submit"]')!.getAttribute('aria-label')).toBe('Send');
  expect(page.box.querySelector('.goes')).toBeNull();
});

test('what is drawn is on the small board that goes with the words', () => {
  written('', { position: { fen: FEN, flip: false, strokes: [{ from: 'f3', to: 'e5', tone: 'neutral' }, { from: 'c6', to: 'c6', tone: 'bad' }] } });
  expect(page.box.querySelectorAll('.goes .stroke')).toHaveLength(2);
  expect(page.box.querySelector('.goes')!.getAttribute('data-tip')).toBe('The coach sees this position and what you drew');
});

test('the Enter that ends a word of a Japanese keyboard sends nothing, in Safari too', () => {
  const onSend = written('こんにち');
  expect(press('Enter', { isComposing: true, keyCode: 229 })).toBe(true);
  // Safari: the word is done already, and only the key code says what the Enter was for.
  expect(press('Enter', { isComposing: false, keyCode: 229 })).toBe(true);
  expect(onSend).not.toHaveBeenCalled();
  expect(press('Enter', { keyCode: 13 })).toBe(false);
  expect(onSend).toHaveBeenCalledTimes(1);
});
