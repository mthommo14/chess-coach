/** What is typed in the one text box, and where it goes. */
import { doing, draw, press, write, type Drawn } from '../../../../dev/fake-page';

import { positionBoard } from '../store/play';
import { START_FEN } from '../store/model';
import { workspace } from '../store/workspace';
import { Composer } from './Composer';

let page: Drawn;
beforeEach(() => {
  jest.useFakeTimers();
  HTMLElement.prototype.hidePopover ??= () => undefined;
  Object.assign(window, { visualViewport: null });
  // Nobody answers.
  globalThis.fetch = () => new Promise(() => undefined);
  doing(() => workspace.change(() => positionBoard('p', START_FEN)));
});
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

const open = () => (page = draw(<Composer talk phone={false} />));
const box = () => page.box.querySelector('textarea')!;
const type = (text: string) => {
  write(box(), text);
  press('Enter', {}, box());
};
const answering = () => doing(() => workspace.changeThread((thread) => ({ ...thread, chat: { ...thread.chat, turn: { status: 'running', startedAt: '2027-01-01T00:00:00Z', assistantId: 'a' } } })));

test('a move that is typed while the coach answers goes on the board and not to the coach', () => {
  open();
  answering();
  type('e4');
  expect(workspace.onShow()).toMatchObject({ line: { moves: [{ san: 'e4' }] } });
  expect(workspace.active()).toMatchObject({ draft: '', later: false });
});

test('and a question waits for the end of the answer', () => {
  open();
  answering();
  type('Why not the knight?');
  expect(workspace.active()).toMatchObject({ draft: 'Why not the knight?', later: true });
});
