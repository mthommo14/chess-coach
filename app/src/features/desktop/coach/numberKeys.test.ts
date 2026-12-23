import { aimOf } from './numberKeys';

const key = (code: string, set: object = {}) => ({ code, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, target: null, ...set });
const field = (value: string, type = 'textarea') => ({ target: { value, type } as unknown as EventTarget });

test('a number presses something while nothing is being typed, and with Alt always', () => {
  const place = (...args: Parameters<typeof aimOf>) => aimOf(...args)?.index ?? null;
  expect(place(key('Digit2'), 3)).toBe(1);
  expect(place(key('Numpad3'), 3)).toBe(2);
  expect(place(key('Digit4'), 3)).toBeNull();
  expect(place(key('Digit0'), 3)).toBeNull();
  expect(place(key('KeyA'), 3)).toBeNull();
  expect(place(key('Digit1', field('')), 3)).toBe(0);
  expect(place(key('Digit1', field('after move 1')), 3)).toBeNull();
  expect(place(key('Digit1', { ...field('after move 1'), altKey: true }), 3)).toBe(0);
  expect(place(key('Digit1', { ctrlKey: true }), 3)).toBeNull();
});

test('in an empty text box it can be the beginning of something, and nowhere else', () => {
  const waits = (set: object) => aimOf(key('Digit1', set), 3)!.field !== null;
  expect(waits(field(''))).toBe(true);
  expect(waits({ ...field(''), altKey: true })).toBe(false);
  expect(waits(field('', 'button'))).toBe(false);
  expect(waits({})).toBe(false);
});
