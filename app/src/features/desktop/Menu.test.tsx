import { doing, draw, press, type Drawn } from '../../../dev/fake-page';

import { MenuBtn } from './ui';

let page: Drawn;
let byKey = false;
const matches = HTMLElement.prototype.matches;

beforeEach(() => {
  // The page of the tests does not know what was used last, and has nothing that opens over a page.
  function known(this: HTMLElement, selector: string) {
    return selector === ':focus-visible' ? byKey && this === document.activeElement : matches.call(this, selector);
  }
  Object.assign(HTMLElement.prototype, { matches: known, hidePopover: () => undefined });
  page = draw(<MenuBtn title="Thread" items={['Rename', 'Copy the position', 'Delete'].map((label) => ({ id: label, label, run: () => undefined }))}>More</MenuBtn>);
});
afterEach(() => {
  page.end();
  HTMLElement.prototype.matches = matches;
});

const opens = (key: boolean) => {
  byKey = key;
  const list = page.box.querySelector('[role="menu"]')!;
  for (const type of ['beforetoggle', 'toggle']) doing(() => list.dispatchEvent(Object.assign(new Event(type), { newState: 'open' })));
};
const on = () => (document.activeElement?.getAttribute('role') === 'menu' ? 'the menu' : document.activeElement?.textContent);

test('a menu that is opened with a key begins at its first line', () => {
  opens(true);
  expect(on()).toBe('Rename');
});

test('a finger that scrolls the page beside it closes it, and one that scrolls the menu does not', () => {
  const hide = jest.fn();
  Object.assign(HTMLElement.prototype, { hidePopover: hide });
  opens(false);
  const scrolls = (on: Element) => doing(() => on.dispatchEvent(new Event('touchmove', { bubbles: true })));
  scrolls(page.box.querySelector('[role="menuitem"]')!);
  expect(hide).not.toHaveBeenCalled();
  scrolls(document.body);
  expect(hide).toHaveBeenCalledTimes(1);
});

test('a phone that is turned closes it, and a keyboard that goes away does not', () => {
  const hide = jest.fn();
  Object.assign(HTMLElement.prototype, { hidePopover: hide });
  opens(false);
  const { innerWidth, innerHeight } = window;
  const sized = (width: number, height: number) => {
    Object.assign(window, { innerWidth: width, innerHeight: height });
    doing(() => window.dispatchEvent(new Event('resize')));
  };
  sized(innerWidth, innerHeight - 300);
  expect(hide).not.toHaveBeenCalled();
  sized(innerHeight, innerWidth);
  expect(hide).toHaveBeenCalledTimes(1);
  Object.assign(window, { innerWidth, innerHeight });
});

test('one that is opened with a finger has no line chosen, and the arrow keys still go into it from either end', () => {
  opens(false);
  expect(on()).toBe('the menu');
  press('ArrowDown');
  expect(on()).toBe('Rename');
  opens(false);
  press('ArrowUp');
  expect(on()).toBe('Delete');
});
