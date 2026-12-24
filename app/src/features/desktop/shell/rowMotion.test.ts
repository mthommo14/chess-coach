import { slidesOf } from './rowMotion';

const places = (...ids: string[]) => new Map(ids.map((id, index) => [id, index * 54]));

test('the row that was used comes up a little, and those under it go down by one', () => {
  expect(slidesOf(places('a', 'b', 'c'), places('c', 'a', 'b'))).toEqual([
    { id: 'c', from: 40 },
    { id: 'a', from: -40 },
    { id: 'b', from: -40 },
  ]);
});

test('a new row only appears, and what stays in its place does not move', () => {
  expect(slidesOf(places('a', 'b'), places('a', 'b', 'c'))).toEqual([{ id: 'c', from: null }]);
  expect(slidesOf(places('a', 'b'), places('a', 'b'))).toEqual([]);
});
