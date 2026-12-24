import { doing, draw, press, type Drawn } from '../../../dev/fake-page';

import { MenuBtn } from './ui';

let page: Drawn;
let byKey = false;
const matches = HTMLElement.prototype.matches;

beforeEach(() => {
  // The page of the tests does not know what was used last, and has nothing that opens over a page.
  HTMLElement.prototype.matches = function known(this: HTMLElement, selector: string) {
    return selector === ':focus-visible' ? byKey && this === document.activeElement : matches.call(this, selector);
  };
  Object.assign(HTMLElement.prototype, { hidePopover: () => undefined });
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

test('one that is opened with a finger has no line chosen, and the arrow keys still go into it from either end', () => {
  opens(false);
  expect(on()).toBe('the menu');
  press('ArrowDown');
  expect(on()).toBe('Rename');
  opens(false);
  press('ArrowUp');
  expect(on()).toBe('Delete');
});
