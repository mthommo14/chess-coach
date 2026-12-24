import { closeOver } from './Over';

test('what is pressed closes the window it is in, and not another one that lies under it', () => {
  const [under, onTop] = [{ close: jest.fn() }, { close: jest.fn() }];
  // The one under it comes first in the page.
  Object.assign(globalThis, { document: { querySelector: () => under } });
  closeOver({ currentTarget: { closest: () => onTop } as unknown as Element });
  expect(under.close).not.toHaveBeenCalled();
  expect(onTop.close).toHaveBeenCalledTimes(1);
});
