import '../../../../dev/fake-page';

/** What a canvas was told to draw: the place in the picture it was taken from, and where it was put. */
type Put = readonly [from: number, x: number, y: number, side: number];

let puts: Map<HTMLCanvasElement, Put[]>;
let asked: { src: string; onload: (() => void) | null; onerror: (() => void) | null }[];
let stamp: typeof import('./stamps').stamp;

beforeEach(() => {
  puts = new Map();
  asked = [];
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const put = (_: unknown, ...at: number[]) => void puts.set(this, [...(puts.get(this) ?? []), at.length > 4 ? [at[0]!, at[4]!, at[5]!, at[6]!] : [0, at[0]!, at[1]!, at[2]!]]);
    return { drawImage: put } as unknown as null;
  });
  globalThis.Image = class {
    src = '';
    onload = null;
    onerror = null;
    constructor() {
      asked.push(this);
    }
  } as unknown as typeof Image;
  jest.isolateModules(() => {
    ({ stamp } = jest.requireActual<typeof import('./stamps')>('./stamps'));
  });
});
afterEach(() => jest.restoreAllMocks());

const canvas = () => document.createElement('canvas');
const settle = () => new Promise((done) => setTimeout(done));
const come = async () => {
  for (const image of asked) image.onload?.();
  await settle();
};
const KING = { code: 'wK', col: 4, row: 7 } as const;
const PAWN = { code: 'bP', col: 0, row: 1 } as const;

test('the pieces are there as soon as their set is, and those of the next board at once', async () => {
  const [one, two] = [canvas(), canvas()];
  stamp(one, 176, 'fantasy', [KING, PAWN]);
  expect(asked).toHaveLength(12);
  expect(puts.size).toBe(0);
  await come();
  expect(puts.get(one)).toEqual([[0, 88, 154, 22], [11 * 22, 0, 22, 22]]);
  stamp(two, 176, 'fantasy', [PAWN]);
  expect(puts.get(two)).toEqual([[11 * 22, 0, 22, 22]]);
  expect(asked).toHaveLength(12);
  // The two boards, and each piece drawn once in this size.
  expect(puts.size).toBe(3);
});

test('where a square is no whole number of pixels each piece still begins on one', async () => {
  const board = canvas();
  stamp(board, 220, 'fantasy', [{ ...KING, col: 1 }, { ...KING, col: 2 }]);
  await come();
  expect(board.width).toBe(220);
  expect(puts.get(board)!.map(([, x]) => x)).toEqual([28, 55]);
});

test('a board that is gone or shows something else before its pieces are there gets none of the old ones', async () => {
  const board = canvas();
  stamp(board, 176, 'fantasy', [KING])();
  stamp(board, 176, 'fantasy', [PAWN]);
  await come();
  expect(puts.get(board)).toEqual([[11 * 22, 0, 22, 22]]);
});

test('a set that did not come is asked for again by the next board, and this one has the app’s own pieces', async () => {
  const without = canvas();
  stamp(without, 176, 'celtic', [KING]);
  asked[0]!.onerror!();
  await settle();
  expect(asked).toHaveLength(24);
  expect(asked.slice(12).every(({ src }) => src.startsWith('data:'))).toBe(true);
  await come();
  expect(puts.get(without)).toEqual([[0, 88, 154, 22]]);
  const board = canvas();
  stamp(board, 176, 'celtic', [KING]);
  expect(asked).toHaveLength(36);
  expect(asked.slice(24).every(({ src }) => src.startsWith('/pieces/celtic/'))).toBe(true);
  await come();
  expect(puts.get(board)).toHaveLength(1);
});
