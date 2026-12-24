import { onViewport } from './viewport';

const handlers = new Map<string, Set<() => void>>();
const keep = {
  addEventListener: (type: string, handler: () => void) => void handlers.set(type, (handlers.get(type) ?? new Set()).add(handler)),
  removeEventListener: (type: string, handler: () => void) => void handlers.get(type)?.delete(handler),
};
const seen = { ...keep, height: 844, offsetTop: 0, scale: 1 };
const page = { ...keep, innerWidth: 390, innerHeight: 844, visualViewport: seen };
const setProperty = jest.fn();
const before = { window: globalThis.window, document: globalThis.document };
const tell = () => handlers.get('resize')?.forEach((handler) => handler());

beforeAll(() => void Object.assign(globalThis, { window: page, document: { documentElement: { style: { setProperty } } } }));
afterAll(() => void Object.assign(globalThis, before));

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
