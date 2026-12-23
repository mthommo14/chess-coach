import { layoutOf } from './geometry';

test('the board has the size the design gives it', () => {
  expect(layoutOf(1440, 900).board).toBe(680);
  expect(layoutOf(1280, 720)).toMatchObject({ phone: false, board: 544 });
  expect(layoutOf(390, 844)).toMatchObject({ phone: true, board: 352 });
});

test('the columns hold still between a narrow desktop and a wide one', () => {
  expect(layoutOf(960, 800)).toMatchObject({ left: 260, dock: 276 });
  expect(layoutOf(1920, 1080)).toMatchObject({ left: 364, dock: 462 });
});

test('the smallest phone and a very low window still get whole squares', () => {
  expect(layoutOf(320, 568).board).toBe(264);
  expect(layoutOf(1280, 300).board % 8).toBe(0);
});
