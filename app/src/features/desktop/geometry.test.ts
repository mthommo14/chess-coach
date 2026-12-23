import { layoutOf } from './geometry';

test.each([
  // Measured in the design: window, kind, threads, board, sheet.
  [1920, 1080, 'wide', 272, 848, 728],
  [1600, 900, 'wide', 272, 672, 584],
  [1440, 900, 'wide', 256, 672, 432],
  [1366, 768, 'wide', 240, 584, 432],
  [1280, 720, 'wide', 240, 536, 432],
  [1200, 800, 'rail', 64, 568, 432],
  [1024, 768, 'rail', 64, 552, 352],
  [960, 720, 'rail', 64, 488, 352],
  [768, 1024, 'phone', 0, 608, 768],
  [430, 932, 'phone', 0, 424, 430],
  [390, 844, 'phone', 0, 384, 390],
  [360, 740, 'phone', 0, 320, 360],
  [320, 568, 'phone', 0, 264, 320],
  [844, 390, 'side', 0, 376, 440],
] as const)('%i by %i is laid out as the design has it', (width, height, kind, side, board, sheet) => {
  expect(layoutOf(width, height)).toMatchObject({ kind, side, board, sheet });
});

test('only a sheet with room for it has two columns', () => {
  expect(layoutOf(1920, 1080).two).toBe(true);
  expect(layoutOf(1600, 900).two).toBe(false);
  expect(layoutOf(1440, 900).two).toBe(false);
});

test('every window has whole squares, and the three places fit beside one another', () => {
  const wrong: string[] = [];
  for (let width = 320; width <= 2600; width += 7) {
    for (let height = 300; height <= 1500; height += 61) {
      const { kind, side, board, sheet } = layoutOf(width, height);
      const fits = kind === 'phone' ? board <= width : side + board + sheet <= width;
      if (board % 8 !== 0 || board < 160 || !fits) wrong.push(`${width} by ${height}`);
    }
  }
  expect(wrong).toEqual([]);
});

test('the lines of Stockfish have their height kept free, and only a phone with little room takes it from the talk', () => {
  expect(layoutOf(1280, 720)).toMatchObject({ board: 536, lines: 0 });
  expect(layoutOf(1280, 720, { over: 3 })).toMatchObject({ board: 472, lines: 60 });
  expect(layoutOf(1024, 768, { over: 2 })).toMatchObject({ board: 544, lines: 40 });
  expect(layoutOf(390, 844, { over: 3 })).toMatchObject({ board: 368, lines: 60 });
  expect(layoutOf(320, 568, { over: 3 })).toMatchObject({ board: 264, lines: 60 });
  // The keyboard leaves no room for them.
  expect(layoutOf(390, 844, { over: 3, typing: 500 })).toMatchObject({ board: 320, lines: 0 });
});

test('a phone in its browser has squares that a finger hits with ease', () => {
  expect(layoutOf(390, 664).board).toBe(280);
  expect(layoutOf(360, 616).board).toBe(264);
  expect(layoutOf(390, 664, { over: 3 }).board).toBe(264);
});

test('the keyboard and the first visit make the board of a phone smaller', () => {
  expect(layoutOf(390, 844, { typing: 500 }).board).toBe(320);
  expect(layoutOf(390, 844, { typing: 250 }).board).toBe(160);
  expect(layoutOf(320, 568, { first: true }).board).toBe(224);
  expect(layoutOf(390, 664, { first: true }).board).toBe(224);
  expect(layoutOf(390, 844, { first: true }).board).toBe(384);
});
