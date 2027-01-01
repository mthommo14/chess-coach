import { changed, putOn, moved, pressed, ready, settingFrom, typed, undone, type Setting } from './setting';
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

test('a letter is a white piece, and the same letter again a black one', () => {
  const one = typed(settingFrom(EMPTY), 'f3', 'N');
  const two = typed(one, 'f3', 'N');
  expect([one, two, typed(two, 'f3', 'N')].map(({ setup }) => setup.pieces)).toEqual([{ f3: 'wN' }, { f3: 'bN' }, { f3: 'wN' }]);
  expect([two.says, undone(two).setup.pieces]).toEqual(['black knight on f3', {}]);
  // All the pieces came at once, so only the one on the square changes.
  expect(typed(changed(settingFrom(EMPTY), FULL), 'b1', 'N').setup.pieces).toEqual({ ...FULL.pieces, b1: 'bN' });
});

test('a black king that is typed leaves the white one where it was', () => {
  const both = { e1: 'wK', e8: 'bK' };
  const letters = (now: Setting, square: string, times: number) => Array(times).fill(square).reduce<Setting>((last) => typed(last, square, 'K'), now);
  const kings = letters(typed(settingFrom(EMPTY), 'e1', 'K'), 'e8', 2);
  expect(kings.setup.pieces).toEqual(both);
  expect(letters(kings, 'd8', 1).setup.pieces).toEqual({ d8: 'wK', e8: 'bK' });
  expect(letters(kings, 'd8', 2).setup.pieces).toEqual({ e1: 'wK', d8: 'bK' });
  expect(letters(kings, 'd8', 3).setup.pieces).toEqual({ d8: 'wK', e8: 'bK' });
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

test('what is taken back is said, also a second time', () => {
  const two = putOn(putOn(settingFrom(EMPTY), 'e4', 'wN'), 'd5', 'bP');
  const once = undone(two);
  expect([once.says, undone(once).says]).toEqual(['Taken back: d5 is empty', 'Taken back: e4 is empty']);
});
