/** A number presses an answer only while the answers are in sight. */
import { draw, doing, press, type Drawn } from '../../../../dev/fake-page';

import { back } from '../shell/boards/back';
import { menu } from '../shell/fold/menu';
import { useNumberKeys } from './numberKeys';

const pressed = jest.fn();
function Answers({ covered = false }: { readonly covered?: boolean }) {
  useNumberKeys(['Play on', 'Show me'], pressed);
  return <section data-sheet="talk" inert={covered} />;
}

let page: Drawn;
beforeEach(() => pressed.mockClear());
afterEach(() => {
  page.end();
  jest.restoreAllMocks();
});
const two = () => press('2', { code: 'Digit2' });

test('it presses an answer that is in sight', () => {
  page = draw(<Answers />);
  two();
  expect(pressed).toHaveBeenCalledWith(1, false);
});

test('it is part of what is looked for while the menu with the search is open', () => {
  page = draw(<Answers />);
  doing(() => menu.open('places'));
  two();
  expect(pressed).not.toHaveBeenCalled();
  doing(() => menu.close());
  two();
  expect(pressed).toHaveBeenCalledTimes(1);
});

test('and while all the boards are in sight', () => {
  page = draw(<Answers />);
  jest.spyOn(back, 'now').mockReturnValue({} as ReturnType<typeof back.now>);
  two();
  expect(pressed).not.toHaveBeenCalled();
});

test('it means nothing to what lies under a page of the library', () => {
  page = draw(<Answers covered />);
  two();
  expect(pressed).not.toHaveBeenCalled();
});
