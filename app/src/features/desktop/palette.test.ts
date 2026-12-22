import { boardTint, contrast, inkOn, MIN_SQUARE_CONTRAST, parseHex, PRESETS, TOKENS } from './palette';

test('every preset has squares that are easy to tell apart and coordinates that can be read', () => {
  for (const preset of PRESETS) {
    expect(contrast(preset.light, preset.dark)).toBeGreaterThanOrEqual(MIN_SQUARE_CONTRAST);
    expect(contrast(inkOn(preset.dark), preset.dark)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(inkOn(preset.light), preset.light)).toBeGreaterThanOrEqual(4.5);
  }
});

test.each(['light', 'dark'] as const)('text meets 4.5:1 on its surfaces in the %s theme', (scheme) => {
  const c = TOKENS[scheme];
  const inks = ['ink', 'second', 'muted', 'blue', 'brilliant', 'good', 'book', 'warn', 'hot', 'bad'] as const;
  for (const ground of ['ground', 'side', 'surface'] as const) {
    for (const ink of inks) expect([ink, ground, contrast(c[ink], c[ground]) >= 4.5]).toEqual([ink, ground, true]);
  }
  expect(contrast('#FFFFFF', c.accent)).toBeGreaterThanOrEqual(4.5);
  // The symbol in a grade's mark is drawn in the ground's colour, and a field's edge has to be found.
  for (const mark of inks.slice(4)) expect(contrast(c.ground, c[mark])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(c.field, c.surface)).toBeGreaterThanOrEqual(3);
});

test('the symbol on a graded square reads on its own tint and every grade has one', () => {
  expect(boardTint(null)).toBe(boardTint(undefined));
  expect(boardTint('blunder')).toBe(boardTint('allowed_mate'));
  expect(contrast('#151515', boardTint('blunder'))).toBeGreaterThanOrEqual(4.5);
});

test('hex colours are read with or without the hash and refused otherwise', () => {
  expect(parseHex('6b879c')).toBe('#6B879C');
  expect(parseHex(' #6b879c ')).toBe('#6B879C');
  expect(parseHex('#6b8')).toBeNull();
  expect(parseHex('blue')).toBeNull();
});
