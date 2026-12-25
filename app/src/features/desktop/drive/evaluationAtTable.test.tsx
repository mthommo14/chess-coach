/** Stockfish looks at the boards that lie on the table, and rests when it has been through them. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import type { EnginePort } from '../engine/client';
import { analysisOf, engine } from '../engine/engine';
import { fenAt, lineFrom } from '../store/line';
import { START_FEN, type Board } from '../store/model';
import { gameForTwo } from '../store/play';
import { newId, workspace } from '../store/workspace';
import { Drivers } from './Drivers';
import { scoresOf } from './evaluation';

/** A worker that finds something for a position when the test wants it to. */
class FakePort implements EnginePort {
  onmessage: EnginePort['onmessage'] = null;
  onerror: EnginePort['onerror'] = null;
  readonly searched: string[] = [];
  private waits = false;
  postMessage(message: string) {
    if (message === 'uci') this.say('uciok');
    if (message === 'isready') this.say('readyok');
    if (message === 'stop') this.answer();
    if (message.startsWith('position fen ')) this.searched.push(message.slice('position fen '.length));
    if (message.startsWith('go ')) this.waits = true;
  }
  terminate() {}
  private say(data: string) {
    this.onmessage?.({ data });
  }
  /** False when nothing is asked of it. */
  answer(): boolean {
    if (!this.waits) return false;
    this.waits = false;
    this.say('info depth 18 multipv 1 score cp 20 pv e2e4');
    this.say('bestmove e2e4');
    return true;
  }
}

/** Two people moved their knights to and fro for so many moves, with a pawn now and then, and one gave up. */
function longGame(plies: number, pawns: string, cursor: number): Board {
  const ucis = Array.from({ length: Math.ceil(plies / 4) }, (_, round) => {
    const file = round % 20 === 0 ? pawns[round / 20] : undefined;
    return file ? [`${file}2${file}3`, `${file}7${file}6`, 'g1f3', 'g8f6', 'f3g1', 'f6g8'] : ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  }).flat();
  const board = gameForTwo(newId(), { turns: false });
  const line = lineFrom(START_FEN, ucis.slice(0, plies).map((uci) => ({ uci })), 'me');
  return { ...board, subject: { ...board.subject, resigned: true } as Board['subject'], line: { ...line, cursor } };
}

let drawn: Drawn;
let port: FakePort;
beforeEach(() => {
  jest.useFakeTimers();
  globalThis.fetch = () => new Promise(() => undefined);
  globalThis.Worker = function Worker() {
    port = new FakePort();
    return port;
  } as unknown as typeof Worker;
});
afterEach(() => {
  drawn.end();
  jest.useRealTimers();
});

test('two long games that are over, side by side, are looked through once, and then Stockfish rests', () => {
  const [one, other] = [longGame(260, 'abcd', 100), longGame(260, 'hgfe', 50)];
  workspace.changeThread((thread) => ({ ...thread, boards: [one, other], board: one.id }));
  drawn = draw(<Drivers beside={other.id} />);
  expect(workspace.onShow().id).toBe(one.id);
  doing(() => {
    while (port.searched.length < 1500 && port.answer());
  });
  expect(port.answer()).toBe(false);
  expect(port.searched.slice(0, 2)).toEqual([fenAt(one.line), fenAt(other.line)]);
  // Neither of them is left without a graph, and what has been found is still there.
  const known = [one, other].map((board) => scoresOf(board, engine.get(), 1).filter((cp) => cp !== null).length);
  expect(Math.abs(known[0]! - known[1]!)).toBeLessThanOrEqual(1);
  expect(known[0]).toBeGreaterThan(100);
  expect(port.searched.every((fen) => analysisOf(engine.get(), fen) !== null)).toBe(true);
});
