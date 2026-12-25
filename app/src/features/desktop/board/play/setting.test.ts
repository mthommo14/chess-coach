import { putOn, moved, pressed, ready, settingFrom, undone } from './setting';
import { EMPTY, FULL, type Setup } from './setup';

const with_ = (pieces: Setup['pieces']) => settingFrom({ ...EMPTY, pieces });

test('a piece from a tray goes on every square that is pressed, and on the same one again it goes away', () => {
  const knight = ready(settingFrom(EMPTY), 'wN');
  const two = pressed(pressed(knight, 'c3'), 'f3');
  expect([two.setup.pieces, two.tool]).toEqual([{ c3: 'wN', f3: 'wN' }, 'wN']);
  expect(pressed(two, 'c3').setup.pieces).toEqual({ f3: 'wN' });
  expect(ready(two, 'wN').tool).toBeNull();
});

test('without one, the first press picks a piece up and the second puts it down', () => {
  const rook = pressed(with_({ a1: 'wR', a8: 'bR' }), 'a1');
  expect([rook.picked, rook.says]).toEqual(['a1', 'white rook picked up']);
  expect(pressed(rook, 'a1').picked).toBeNull();
  expect(pressed(rook, 'a8')).toMatchObject({ setup: { pieces: { a8: 'wR' } }, picked: null, says: 'white rook on a8' });
  const empty = with_({});
  expect(pressed(empty, 'd4')).toBe(empty);
});

test('what takes pieces away leaves the empty squares alone', () => {
  const broom = ready(with_({ d4: 'bQ' }), 'none');
  expect(pressed(broom, 'd4')).toMatchObject({ setup: { pieces: {} }, says: 'd4 is empty' });
  expect(pressed(broom, 'e4')).toBe(broom);
});

test('every change can be taken back, and one that changes nothing is none', () => {
  const begun = settingFrom(FULL);
  const two = moved(putOn(begun, 'e2', null), 'd2', 'd4');
  expect(two.past).toHaveLength(2);
  expect(undone(undone(two)).setup).toBe(FULL);
  expect(undone(begun)).toBe(begun);
  expect(moved(begun, 'd2', 'd2').past).toEqual([]);
  expect(moved(begun, 'd2', null).setup.pieces.d2).toBeUndefined();
});
