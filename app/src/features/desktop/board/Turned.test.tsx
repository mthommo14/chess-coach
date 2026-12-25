import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { flip, playOnBoard } from '../drive/actions';
import { Turned } from './Turned';

let page: Drawn;
beforeEach(() => (page = draw(<Turned />)));
afterEach(() => page.end());
const said = () => page.box.querySelector('[aria-live]')!.textContent;

test('a board that is turned says which side is at the bottom', () => {
  expect(said()).toBe('');
  doing(flip);
  expect(said()).toBe('Black at the bottom');
  doing(flip);
  expect(said()).toBe('White at the bottom');
  doing(() => playOnBoard('e2e4'));
  expect(said()).toBe('');
});
