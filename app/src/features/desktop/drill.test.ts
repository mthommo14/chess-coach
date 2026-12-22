import type { LessonLine, LessonMove } from '@/api/types';

import { drillHint, drillMove, drillReply, drillShow, drillTurn, startDrill } from './drill';

const move = (uci: string, san: string, by: 'you' | 'opponent'): LessonMove => ({
  uci, san, by, note: null, win: 50, popularity: null, games: 0, source: 'book',
});
const LINE: LessonLine = {
  id: 'l1', name: 'Main line', drills: 0, last_mistakes: null,
  moves: [move('e2e4', 'e4', 'you'), move('e7e5', 'e5', 'opponent'), move('b1c3', 'Nc3', 'you')],
};

test('a line is played through, his moves by him and theirs by themselves', () => {
  let drill = startDrill(LINE);
  expect(drillTurn(drill)).toBe('you');
  drill = drillMove(drill, 'e2e4');
  expect(drillTurn(drill)).toBe('opponent');
  expect(drillMove(drill, 'b1c3')).toBe(drill); // not his turn
  drill = drillReply(drill);
  drill = drillMove(drill, 'b1c3');
  expect(drillTurn(drill)).toBe('done');
  expect(drill.mistakes).toBe(0);
});

test('a wrong move stays off the board, counts, and the second one brings the answer', () => {
  let drill = drillMove(startDrill(LINE), 'd2d4');
  expect(drill).toMatchObject({ at: 0, mistakes: 1, tries: 1, wrong: 'd2d4' });
  expect(drillHint(drill)).toBeNull();
  drill = drillMove(drill, 'g1f3');
  expect(drillHint(drill)).toEqual({ from: 'e2', to: 'e4' });
  drill = drillMove(drill, 'e2e4');
  expect(drill).toMatchObject({ at: 1, mistakes: 2, tries: 0, wrong: null, slips: { 0: 'd2d4' } });
  expect(drillHint(drill)).toBeNull();
});

test('asking for the move shows it and counts once', () => {
  let drill = drillShow(startDrill(LINE));
  expect(drill).toMatchObject({ at: 0, mistakes: 1, wrong: null, slips: { 0: null } });
  expect(drillHint(drill)).toEqual({ from: 'e2', to: 'e4' });
  expect(drillShow(drill)).toBe(drill);
  drill = drillMove(drill, 'e2e4');
  expect(drill).toMatchObject({ at: 1, mistakes: 1 });
  expect(drillShow(drill)).toBe(drill); // their move, so there is nothing to show
  expect(drillShow(drillMove(startDrill(LINE), 'd2d4'))).toMatchObject({ mistakes: 2, slips: { 0: 'd2d4' } });
});
