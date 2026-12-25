import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { setPen, usePen } from '../board/pen';
import { workspace } from '../store/workspace';
import { More } from './Coach';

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
