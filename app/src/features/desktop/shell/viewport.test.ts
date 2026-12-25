import { onViewport, viewportNow } from './viewport';

const handlers = new Map<string, Set<() => void>>();
const keep = {
  addEventListener: (type: string, handler: () => void) => void handlers.set(type, (handlers.get(type) ?? new Set()).add(handler)),
  removeEventListener: (type: string, handler: () => void) => void handlers.get(type)?.delete(handler),
};
const seen = { ...keep, height: 844, offsetTop: 0, scale: 1 };
const page = { ...keep, innerWidth: 390, innerHeight: 844, visualViewport: seen };
const setProperty = jest.fn();
const glass = { safe: '' };
/** The bar at the side of a page that scrolls is 15 wide. */
const root = {
  style: { setProperty },
  scrolls: false,
  toggleAttribute: (_: string, on: boolean) => void (root.scrolls = on),
  get clientWidth() {
    return page.innerWidth - (root.scrolls ? 15 : 0);
  },
};
const before = { window: globalThis.window, document: globalThis.document, getComputedStyle: globalThis.getComputedStyle };
const tell = () => handlers.get('resize')?.forEach((handler) => handler());

beforeAll(() => void Object.assign(globalThis, { window: page, document: { documentElement: root }, getComputedStyle: () => ({ getPropertyValue: () => glass.safe }) }));
afterAll(() => void Object.assign(globalThis, before));

it('tells what the glass keeps for itself, and hears when the bar at its foot comes back', () => {
  const [heard, seenNow] = [jest.fn(), jest.fn()];
  glass.safe = '0px 47px 21px 47px';
  const stop = onViewport(() => heard(viewportNow().safe));
  seenNow(viewportNow().safe);
  expect(seenNow).toHaveBeenCalledWith({ top: 0, right: 47, bottom: 21, left: 47 });
  tell();
  expect(heard).not.toHaveBeenCalled();
  // A browser that knows nothing of it says nothing.
  glass.safe = '';
  tell();
  expect(heard).toHaveBeenCalledWith({ top: 0, right: 0, bottom: 0, left: 0 });
  stop();
});

it('is as high as a small phone where the page is four times as large, and scrolls, until it has its own size again', () => {
  const stop = onViewport(() => {});
  Object.assign(page, { innerWidth: 360, innerHeight: 225 });
  seen.height = 225;
  tell();
  expect(viewportNow()).toMatchObject({ width: 345, height: 568, above: null });
  expect(root.scrolls).toBe(true);
  Object.assign(page, { innerWidth: 390, innerHeight: 844 });
  seen.height = 844;
  tell();
  expect(viewportNow()).toMatchObject({ width: 390, height: 844 });
  expect(root.scrolls).toBe(false);
  stop();
});

it('tells the page and a window over it when a phone is turned', () => {
  const [one, two] = [jest.fn(), jest.fn()];
  const stop = [onViewport(one), onViewport(two)];
  Object.assign(page, { innerWidth: 844, innerHeight: 390 });
  seen.height = 390;
  tell();
  expect([one.mock.calls.length, two.mock.calls.length]).toEqual([1, 1]);
  stop[0]!();
  seen.height = 200;
  tell();
  expect([one.mock.calls.length, two.mock.calls.length]).toEqual([1, 2]);
  // What lies over the page ends above the keyboard.
  expect(setProperty).toHaveBeenLastCalledWith('--seen', '200px');
  stop[1]!();
  expect([...handlers.values()].every((left) => left.size === 0)).toBe(true);
});
