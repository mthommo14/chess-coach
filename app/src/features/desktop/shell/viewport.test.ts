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
  hasAttribute: () => root.scrolls,
  toggleAttribute: (_: string, on: boolean) => void (root.scrolls = on),
  get clientWidth() {
    return page.innerWidth - (root.scrolls ? 15 : 0);
  },
};
const before = {
  window: globalThis.window,
  document: globalThis.document,
  getComputedStyle: globalThis.getComputedStyle,
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
};
const tell = () => handlers.get('resize')?.forEach((handler) => handler());
/** What makes the browser lay the page out. */
const asked = jest.fn(() => ({ getPropertyValue: () => glass.safe }));
const frames = new Map<number, () => void>();
let last = 0;
/** A frame of the browser: what is asked for in it comes in the next one. */
const frame = () => {
  const due = [...frames.values()];
  frames.clear();
  for (const run of due) run();
};
const resize = (width: number, height: number) => {
  Object.assign(page, { innerWidth: width, innerHeight: height });
  seen.height = height;
  tell();
};

beforeAll(
  () =>
    void Object.assign(globalThis, {
      window: page,
      document: { documentElement: root },
      getComputedStyle: asked,
      requestAnimationFrame: (run: () => void) => (frames.set(++last, run), last),
      cancelAnimationFrame: (id: number) => void frames.delete(id),
    }),
);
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

describe('a window that is pulled', () => {
  const heard = jest.fn();
  let stop = () => {};
  beforeEach(() => {
    glass.safe = '';
    Object.assign(page, { innerWidth: 1440, innerHeight: 900 });
    seen.height = 900;
    heard.mockClear();
    stop = onViewport(() => heard(viewportNow()));
    asked.mockClear();
  });
  afterEach(() => {
    stop();
    expect(frames.size).toBe(0);
  });

  it('is told of each size at once, and nothing else is asked before the page is laid out for the last', () => {
    for (const width of [1430, 1420, 1410]) {
      resize(width, 900);
      // The browser tells of it once more, for what is seen of it.
      tell();
      expect(heard).toHaveBeenLastCalledWith(expect.objectContaining({ width, height: 900 }));
      expect(setProperty).toHaveBeenLastCalledWith('--seen', '900px');
      frame();
    }
    expect(heard).toHaveBeenCalledTimes(3);
    expect(asked).not.toHaveBeenCalled();
    frame();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it('hears two frames later that the glass keeps some of it now, and then with each size', () => {
    glass.safe = '0px 0px 34px 0px';
    resize(1400, 900);
    expect(viewportNow().safe.bottom).toBe(0);
    frame();
    frame();
    expect(heard).toHaveBeenLastCalledWith({ width: 1400, height: 900, safe: { top: 0, right: 0, bottom: 34, left: 0 }, above: null });
    glass.safe = '0px 0px 20px 0px';
    resize(1390, 900);
    expect(viewportNow()).toMatchObject({ width: 1390, safe: { bottom: 20 } });
  });

  it('is asked everything at once when it is turned, and when a keyboard comes and goes', () => {
    resize(900, 1440);
    expect(asked).toHaveBeenCalledTimes(1);
    seen.height = 900;
    tell();
    expect(viewportNow().above).toEqual({ height: 900, top: 0 });
    resize(900, 1000);
    expect(viewportNow()).toMatchObject({ height: 1000, above: null });
    expect(asked).toHaveBeenCalledTimes(3);
  });

  it('is asked everything at once where it is too low for the page, for as long as that scrolls', () => {
    resize(360, 225);
    expect(viewportNow()).toMatchObject({ width: 345, height: 568 });
    resize(370, 230);
    expect(viewportNow()).toMatchObject({ width: 355, height: 568 });
    resize(1440, 900);
    expect(root.scrolls).toBe(false);
    expect(viewportNow()).toMatchObject({ width: 1440, height: 900 });
    expect(asked).toHaveBeenCalledTimes(3);
  });

  it('asks nothing more once nobody listens', () => {
    resize(1300, 900);
    expect(frames.size).toBe(1);
    stop();
    expect(frames.size).toBe(0);
  });
});
