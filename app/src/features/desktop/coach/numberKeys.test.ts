import { placeOfKey } from './numberKeys';

const key = (code: string, set: object = {}) => ({ code, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, target: null, ...set });
const field = (value: string) => ({ target: { value } as unknown as EventTarget });

test('a number presses something while nothing is being typed, and with Alt always', () => {
  expect(placeOfKey(key('Digit2'), 3)).toBe(1);
  expect(placeOfKey(key('Numpad3'), 3)).toBe(2);
  expect(placeOfKey(key('Digit4'), 3)).toBeNull();
  expect(placeOfKey(key('Digit0'), 3)).toBeNull();
  expect(placeOfKey(key('KeyA'), 3)).toBeNull();
  expect(placeOfKey(key('Digit1', field('')), 3)).toBe(0);
  expect(placeOfKey(key('Digit1', field('after move 1')), 3)).toBeNull();
  expect(placeOfKey(key('Digit1', { ...field('after move 1'), altKey: true }), 3)).toBe(0);
  expect(placeOfKey(key('Digit1', { ctrlKey: true }), 3)).toBeNull();
});
