import { soundOf, waveOf, type Sound } from './sound';

test('a position sounds like what just happened on it', () => {
  expect(soundOf('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', false)).toBe('move');
  expect(soundOf('rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2', true)).toBe('capture');
  // Check comes before a capture, and the end of the game before a check.
  expect(soundOf('rnbqkbnr/ppp2ppp/8/1B1pp3/4P3/8/PPPP1PPP/RNBQK1NR b KQkq - 1 3', true)).toBe('check');
  expect(soundOf('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', false)).toBe('end');
});

test('every sound is short, stays well below the loudest there is, and begins and ends at nothing', () => {
  for (const sound of ['move', 'capture', 'check', 'end', 'solved', 'tick'] as Sound[]) {
    const wave = waveOf(sound, 48000);
    const loudest = wave.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
    expect(wave.length / 48000).toBeLessThan(1);
    expect(loudest).toBeGreaterThan(0.1);
    expect(loudest).toBeLessThan(0.7);
    expect(Math.abs(wave[0]!)).toBeLessThan(0.001);
    expect(Math.abs(wave.at(-1)!)).toBeLessThan(0.001);
  }
});
