import type { EnginePort } from './client';
import { analysisOf, Engine, REMEMBERED, scoreAt } from './engine';

const A = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const B = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

/** A worker that says only what the test makes it say. */
class FakePort implements EnginePort {
  onmessage: EnginePort['onmessage'] = null;
  onerror: EnginePort['onerror'] = null;
  readonly sent: string[] = [];
  closed = false;
  postMessage(message: string) {
    this.sent.push(message);
    if (message === 'uci') this.say('uciok');
    if (message === 'isready') this.say('readyok');
  }
  terminate() {
    this.closed = true;
  }
  say(message: string) {
    this.onmessage?.({ data: message });
  }
  get searches() {
    return this.sent.filter((message) => message.startsWith('position')).map((message) => message.slice('position fen '.length));
  }
}

function open() {
  const ports: FakePort[] = [];
  const engine = new Engine(() => {
    const port = new FakePort();
    ports.push(port);
    return port;
  }, () => 1000);
  return { engine, ports, port: () => ports.at(-1)! };
}

const SKILLED = { step: 5, depth: 5, skill: 2 };
const BEGINNER = { step: 1, depth: 4, thinks_of: 1, sees: 1, taste: 0 };
const info = (cp: number, depth = 12) => `info depth ${depth} multipv 1 score cp ${cp} pv e2e4 e7e5`;
const look = (fen: string, lines = 1, depth = 18) => ({ fen, lines, depth });

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('a score shows as it deepens, and stays when the search is over', () => {
  const { engine, port } = open();
  engine.look([look(A)]);
  port().say(info(20, 9));
  expect(analysisOf(engine.get(), A)).toBeNull();
  port().say(info(25, 10));
  expect(analysisOf(engine.get(), A)).toMatchObject({ depth: 10, finished: 0, lines: [{ cp: 25 }] });
  port().say(info(31, 18));
  port().say('bestmove e2e4');
  expect(analysisOf(engine.get(), A)).toMatchObject({ depth: 18, finished: 18 });
  engine.look([look(A)]);
  expect(port().searches).toEqual([A]);
});

test('the score that is told holds still while Stockfish looks deeper, unless it was wrong, and ends as what was found', () => {
  const { engine, port } = open();
  const says = (score: string, depth: number) => {
    port().say(`info depth ${depth} multipv 1 score ${score} pv e7e5 g1f3`);
    return scoreAt(engine.get(), B, 1);
  };
  // Stockfish says it for the side to move.
  const told = (cp: number, depth: number) => says(`cp ${-cp}`, depth);
  engine.look([look(B)]);
  // 53, 54, 52 and 54 percent for White, and then 59.
  expect([told(30, 10), told(44, 11), told(21, 12), told(43, 13)]).toEqual([30, 30, 30, 30]);
  expect([told(100, 14), told(80, 15)]).toEqual([100, 100]);
  // How soon it is mate is told as it is found.
  expect([says('mate -5', 15), says('mate -4', 16)]).toEqual([9995, 9996]);
  expect([told(900, 17), told(910, 18)]).toEqual([900, 900]);
  port().say('bestmove e2e4');
  expect(scoreAt(engine.get(), B, 1)).toBe(910);
});

test('a second look that runs out of time leaves the deeper lines there are, and counts as finished', () => {
  const { engine, port } = open();
  engine.look([look(A, 1, 14)]);
  port().say(info(31, 14));
  port().say('bestmove e2e4');
  engine.look([look(A, 1, 18)]);
  port().say(info(-90, 11));
  port().say('bestmove e2e4');
  expect(analysisOf(engine.get(), A)).toMatchObject({ depth: 14, finished: 18, lines: [{ cp: 31 }] });
  engine.look([look(A, 1, 18)]);
  expect(port().searches).toEqual([A, A]);
});

test('what the engine still says about the last position is never taken for the new one', () => {
  const { engine, port } = open();
  engine.look([look(A)]);
  engine.look([look(B)]);
  expect(port().sent.at(-1)).toBe('stop');
  port().say(info(500));
  expect(port().searches).toEqual([A]);
  port().say('bestmove a2a3');
  expect(port().searches).toEqual([A, B]);
  expect(engine.get().found.size).toBe(0);
  port().say(info(40));
  expect(analysisOf(engine.get(), B)!.lines[0]!.cp).toBe(-40);
  expect(analysisOf(engine.get(), A)).toBeNull();
});

describe('a long list of positions', () => {
  const positions = (count: number, name: string) => Array.from({ length: count }, (_, at) => look(`${A} ${name}${at}`, 1, 12));
  /** Finds something for whatever it is asked, until it is asked for nothing. An engine that never rests is stopped. */
  const answer = ({ port }: ReturnType<typeof open>) => {
    for (let last = -1; last < port().searches.length && last < 2000; ) {
      last = port().searches.length;
      port().say(info(20));
      port().say('bestmove e2e4');
    }
  };

  test('is gone through once, and then the engine rests, also when it is longer than what it remembers', () => {
    const one = open();
    const looks = positions(REMEMBERED + 50, 'a');
    one.engine.look(looks);
    answer(one);
    expect(one.port().searches).toEqual(looks.slice(0, REMEMBERED).map(({ fen }) => fen));
  });

  test('is not forgotten while it is asked for: what goes is what nobody asks for any more', () => {
    const one = open();
    const looks = positions(REMEMBERED - 50, 'a');
    one.engine.look(looks);
    answer(one);
    one.engine.look(positions(50, 'b'));
    answer(one);
    // The first list is what it has known for longest.
    one.engine.look([look(B), ...looks]);
    answer(one);
    expect(one.port().searches).toHaveLength(REMEMBERED + 1);
    expect(one.port().searches.at(-1)).toBe(B);
    expect(one.engine.get().found.size).toBe(REMEMBERED);
  });
});

test('one search at a time, and only the last position asked for', () => {
  const { engine, port } = open();
  for (const fen of [A, B, A, B]) engine.look([look(fen)]);
  expect(port().sent.filter((message) => message === 'stop')).toHaveLength(1);
  port().say('bestmove a2a3');
  expect(port().searches).toEqual([A, B]);
});

test('the opponent goes first, at its own strength, and then the analysis is full strength again', () => {
  const { engine, port } = open();
  const played: string[] = [];
  engine.look([look(B)]);
  engine.play({ fen: B, last: null, step: SKILLED }, (uci) => played.push(uci));
  port().say('bestmove a7a6');
  expect(played).toEqual([]);
  expect(port().sent.slice(-3)).toEqual(['setoption name Skill Level value 2', `position fen ${B}`, 'go depth 5 movetime 5000']);
  port().say('bestmove e7e5');
  expect(played).toEqual(['e7e5']);
  expect(port().sent).toContain('setoption name Skill Level value 20');
  expect(port().sent.at(-1)).toBe('go depth 18 movetime 1000');
});

test('a move that is no longer wanted is not played', () => {
  const { engine, port } = open();
  const played: string[] = [];
  const stop = engine.play({ fen: B, last: null, step: SKILLED }, (uci) => played.push(uci));
  stop();
  port().say('bestmove e7e5');
  expect(played).toEqual([]);
});

test('everybody who waits for a move gets one, in the order they asked', () => {
  const { engine, port } = open();
  const played: string[] = [];
  engine.play({ fen: B, last: null, step: SKILLED }, (uci) => played.push(`game ${uci}`));
  engine.play({ fen: A, last: null, step: null }, (uci) => played.push(`hint ${uci}`));
  port().say('bestmove e7e5');
  port().say('bestmove e2e4');
  expect(played).toEqual(['game e7e5', 'hint e2e4']);
  // A hint is all that Stockfish has.
  expect(port().sent.slice(-2)).toEqual([`position fen ${A}`, 'go depth 14 movetime 5000']);
  expect(port().sent.filter((message) => message.startsWith('setoption name Skill Level')).at(-1)).toBe('setoption name Skill Level value 20');
});

test('a beginner looks at every move there is, and takes its own pick of them', () => {
  const { engine, port } = open();
  const played: string[] = [];
  // White can only move the king, to three squares, and one of them is the best.
  const fen = '7k/8/8/8/8/8/8/K7 w - - 0 1';
  engine.play({ fen, last: null, step: BEGINNER }, (uci) => played.push(uci));
  expect(port().sent).toContain('setoption name MultiPV value 3');
  port().say('info depth 4 multipv 1 score cp 10 pv a1b1 h8h7');
  port().say('info depth 4 multipv 2 score cp 0 pv a1b2 h8h7');
  port().say('info depth 4 multipv 3 score cp -10 pv a1a2 h8h7');
  port().say('bestmove a1b2');
  // Without a mistake of its own it plays the one with the highest score, not what Stockfish called best.
  expect(played).toEqual(['a1b1']);
});

test('a hidden page rests, and carries on when it is seen again', () => {
  const { engine, port } = open();
  engine.look([look(A)]);
  engine.rest(true);
  expect(port().sent.at(-1)).toBe('stop');
  port().say('bestmove a2a3');
  expect(port().searches).toHaveLength(1);
  engine.rest(false);
  expect(port().searches).toEqual([A, A]);
});

test('an engine that will not start says so, and Retry starts another', () => {
  const { engine, ports } = open();
  engine.look([look(A)]);
  ports[0]!.onerror?.({});
  expect(engine.get().status).toBe('failed');
  expect(ports[0]!.closed).toBe(true);
  engine.retry();
  expect(ports).toHaveLength(2);
  expect(ports[1]!.searches).toEqual([A]);
});

test('an engine that did not start is started again when the page reads everything again, and gives the move that was asked for', () => {
  const { engine, ports } = open();
  const played: string[] = [];
  engine.look([look(A)]);
  ports[0]!.onerror?.({});
  engine.play({ fen: B, last: null, step: null }, (uci) => played.push(uci));
  expect(ports).toHaveLength(1);
  engine.wake();
  expect(engine.get().status).toBe('starting');
  expect(ports).toHaveLength(2);
  ports[1]!.say('bestmove e7e5');
  expect(played).toEqual(['e7e5']);
  expect(engine.get().status).toBe('ready');
});

test('an engine that runs is left alone when the page reads everything again', () => {
  const { engine, ports, port } = open();
  engine.look([look(A)]);
  port().say(info(25, 10));
  engine.wake();
  expect(ports).toHaveLength(1);
  expect(port().searches).toEqual([A]);
  expect(analysisOf(engine.get(), A)).toMatchObject({ depth: 10 });
});

test('an engine that slept with the computer has time to answer when both are awake again', () => {
  const { engine, port } = open();
  engine.look([look(A)]);
  port().say(info(25, 9));
  jest.setSystemTime(Date.now() + 60 * 60_000);
  jest.advanceTimersByTime(20_000);
  expect(engine.get().status).toBe('ready');
  port().say(info(31, 18));
  port().say('bestmove e2e4');
  expect(analysisOf(engine.get(), A)).toMatchObject({ depth: 18, finished: 18 });
});

test('an engine that does not wake up with the computer counts as failed', () => {
  const { engine } = open();
  engine.look([look(A)]);
  jest.setSystemTime(Date.now() + 60 * 60_000);
  jest.advanceTimersByTime(60_000);
  expect(engine.get().status).toBe('failed');
});

test('an engine that stops answering counts as failed', () => {
  const { engine } = open();
  engine.look([look(A)]);
  jest.advanceTimersByTime(20_000);
  expect(engine.get().status).toBe('failed');
});
