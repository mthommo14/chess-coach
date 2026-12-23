import { BOARD, contrast, coordinateOn, cssVariables, MOVE_TINTS, moveTint, parseHex, SWATCHES, swatchName, TOKENS } from './palette';

test.each(['light', 'dark'] as const)('text meets 4.5:1 on its surfaces in the %s theme', (scheme) => {
  const c = TOKENS[scheme];
  for (const ground of ['ground', 'panel', 'surface'] as const) {
    for (const ink of ['ink', 'second', 'muted', 'blue', 'bad', 'warn', 'good'] as const) {
      expect([ink, ground, contrast(c[ink], c[ground]) >= 4.5]).toEqual([ink, ground, true]);
    }
  }
  expect(contrast('#FFFFFF', c.accent)).toBeGreaterThanOrEqual(4.5);
  for (const on of [c.tint, c.wash]) expect(contrast(c.blue, on)).toBeGreaterThanOrEqual(4.5);
});

test('there are fifty colours, each once and each with its own name', () => {
  expect(SWATCHES).toHaveLength(50);
  expect(new Set(SWATCHES.map((one) => one.colour)).size).toBe(50);
  expect(new Set(SWATCHES.map((one) => one.name)).size).toBe(50);
  expect([swatchName(BOARD.light), swatchName(BOARD.dark)]).toEqual(['Pale straw', 'Medium slate']);
});

test('the letters on the squares can be read on every colour there is', () => {
  for (const { colour } of SWATCHES) for (const other of SWATCHES) expect(contrast(coordinateOn(colour, other.colour), colour)).toBeGreaterThanOrEqual(3);
  expect(cssVariables('light', BOARD)['--on-dark']).toBe('#FFFFFF');
});

test('a move that cost something is not marked like one that did not', () => {
  expect(moveTint(null)).toBe(MOVE_TINTS.plain);
  expect(moveTint('best')).toBe(MOVE_TINTS.plain);
  expect(moveTint('blunder')).toBe(MOVE_TINTS.bad);
  expect(moveTint('inaccuracy')).toBe(MOVE_TINTS.warn);
});

test('a stored colour is six hex digits or nothing', () => {
  expect(parseHex('#6b879c')).toBe('#6B879C');
  expect(parseHex('6b879c')).toBeNull();
  expect(parseHex('#6b8')).toBeNull();
});
