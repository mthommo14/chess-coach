import { press } from '../../../../dev/fake-page';

import { listenForTouch, playSound, soundOf, waveOf, type Sound } from './sound';

/** A context of a browser that is silent until somebody touches the page, and takes a while to wake. */
class FakeContext {
  static made = 0;
  static heard = 0;
  static wakesIn = 20;
  static last: FakeContext;
  state = 'suspended';
  sampleRate = 8000;
  currentTime = 0;
  destination = {};
  constructor() {
    FakeContext.made += 1;
    FakeContext.last = this;
  }
  resume = () =>
    new Promise<void>((done) => {
      setTimeout(() => {
        this.state = 'running';
        done();
      }, FakeContext.wakesIn);
    });
  createBuffer = () => ({ copyToChannel: () => undefined });
  createBufferSource = () => ({ playbackRate: { value: 1 }, connect: () => undefined, start: () => (FakeContext.heard += 1) });
}

describe('the first press or key', () => {
  let end = () => {};
  beforeEach(() => {
    jest.useFakeTimers();
    Object.assign(globalThis, { AudioContext: FakeContext });
    end = listenForTouch();
  });
  afterEach(() => {
    end();
    jest.useRealTimers();
  });

  test('has nothing to wait for and is heard, and what went before it stays silent', async () => {
    expect(FakeContext.made).toBe(0);
    await jest.advanceTimersByTimeAsync(2000);
    expect(FakeContext.made).toBe(1);
    // The computer has moved before anybody touched the page.
    playSound('move');
    await jest.advanceTimersByTimeAsync(1000);
    expect(FakeContext.heard).toBe(0);

    press('ArrowLeft');
    playSound('move');
    await jest.advanceTimersByTimeAsync(1000);
    expect(FakeContext.heard).toBe(1);
    press('ArrowLeft');
    playSound('move');
    expect(FakeContext.heard).toBe(2);
    expect(FakeContext.made).toBe(1);
  });

  test('is not heard when the piece has long landed before the machine is awake', async () => {
    const { heard } = FakeContext;
    FakeContext.last.state = 'suspended';
    FakeContext.wakesIn = 600;
    press('ArrowLeft');
    playSound('move');
    await jest.advanceTimersByTimeAsync(1000);
    expect(FakeContext.heard).toBe(heard);
    playSound('move');
    expect(FakeContext.heard).toBe(heard + 1);
  });
});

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
