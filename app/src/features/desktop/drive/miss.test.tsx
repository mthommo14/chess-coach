/** What the server is asked about a wrong try at a puzzle. */
import { draw } from '../../../../dev/fake-page';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import type { Puzzle, PuzzleSet } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import type { Board } from '../store/model';
import { actOnPuzzle, setBoard, setLoaded } from '../store/subjects';
import { useMiss } from './data';

const FORK = (fixtures as unknown as Puzzle[]).find((one) => one.id === 'mine:143211223344:21:missed_chance')!;
const SET = { id: 's1', title: 'My games', count: 1, attempted: 0, puzzles: [FORK] } as unknown as PuzzleSet;

function Miss({ board }: { readonly board: Board }) {
  return <p>{useMiss(board).data?.why}</p>;
}

test('it is told the move before the question, so that a piece which was not taken back is counted', () => {
  const asked: { url: string; body: unknown }[] = [];
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    asked.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Promise(() => undefined);
  }) as typeof fetch;
  const opened = actOnPuzzle(setLoaded(setBoard('p', 's1'), SET, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
  const drawn = draw(<Miss board={opened} />);
  expect(asked).toEqual([]);
  drawn.again(<Miss board={actOnPuzzle(opened, { type: 'move', uci: 'd5c7', now: 1 })} />);
  expect(asked).toEqual([{ url: expect.stringMatching(/\/wrong-move$/), body: { fen: FORK.fen, move: 'd5c7', lead_in: FORK.lead_in!.uci, fen_before_lead_in: FORK.fen_before_lead_in } }]);
  drawn.end();
});

test('it is asked while the move is weighed, and once', () => {
  const asked: string[] = [];
  globalThis.fetch = ((_: string, init?: RequestInit) => {
    asked.push((JSON.parse(String(init?.body)) as { move: string }).move);
    return new Promise(() => undefined);
  }) as typeof fetch;
  const opened = actOnPuzzle(setLoaded(setBoard('p', 's1'), SET, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
  const weighing = actOnPuzzle(opened, { type: 'move', uci: 'd5f6', now: 1, weigh: true });
  const drawn = draw(<Miss board={weighing} />);
  expect(asked).toEqual(['d5f6']);
  drawn.again(<Miss board={actOnPuzzle(weighing, { type: 'weighed', chances: { before: 90, best: 90, after: 20 }, now: 2 })} />);
  expect(asked).toEqual(['d5f6']);
  drawn.end();
});
