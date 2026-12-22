import { contrast, desktopColors, HARBOUR, inkOn, MIN_SQUARE_CONTRAST, parseHex, PRESETS } from './palette';

test('every preset has squares that are easy to tell apart and coordinates that can be read', () => {
  for (const preset of PRESETS) {
    expect(contrast(preset.light, preset.dark)).toBeGreaterThanOrEqual(MIN_SQUARE_CONTRAST);
    expect(contrast(inkOn(preset.dark), preset.dark)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(inkOn(preset.light), preset.light)).toBeGreaterThanOrEqual(4.5);
  }
});

test.each(['light', 'dark'] as const)('text meets 4.5:1 on its surfaces in the %s theme', (scheme) => {
  const c = desktopColors(scheme, HARBOUR);
  const pairs: [string, string][] = [
    [c.foreground, c.screen],
    [c.foreground, c.card],
    [c.foregroundMuted, c.card],
    [c.foregroundMuted, c.cardAlt],
    [c.primaryText, c.card],
    [c.primaryText, c.subtleStrong],
    [c.primaryForeground, c.primary],
    [c.successForeground, c.success],
    [c.dangerForeground, c.danger],
    [c.successForeground, c.card],
    [c.dangerForeground, c.card],
  ];
  for (const [ink, fill] of pairs) expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5);
});

test('hex colours are read with or without the hash and refused otherwise', () => {
  expect(parseHex('6b879c')).toBe('#6B879C');
  expect(parseHex(' #6b879c ')).toBe('#6B879C');
  expect(parseHex('#6b8')).toBeNull();
  expect(parseHex('blue')).toBeNull();
});
