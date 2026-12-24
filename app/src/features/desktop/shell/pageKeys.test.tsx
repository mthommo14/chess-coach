/** Enter with the focus on nothing in particular: it goes on with what is in sight, and never with what lies under a page. */
import { draw, press, type Drawn } from '../../../../dev/fake-page';

import { usePageKeys, type KeyActs } from './pageKeys';

const went = jest.fn();
function App({ covered }: { readonly covered: boolean }) {
  usePageKeys({} as KeyActs);
  return <section inert={covered}><button type="button" data-goes-on onClick={went}>Go on</button></section>;
}

let page: Drawn;
beforeEach(() => went.mockClear());
afterEach(() => page.end());

test('Enter goes on with a new thread', () => {
  page = draw(<App covered={false} />);
  press('Enter');
  expect(went).toHaveBeenCalledTimes(1);
});

test('Enter on a page does not press what lies under the page', () => {
  page = draw(<App covered />);
  press('Enter');
  expect(went).not.toHaveBeenCalled();
});
