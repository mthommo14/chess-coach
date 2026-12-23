import type { Color } from '@/api/types';

import { lessonRequest, toLearn } from './openingBook';

const games = (opening: string | null, color: Color, count: number) => Array.from({ length: count }, () => ({ opening, color }));

test('the openings the player meets most come first, by family and side', () => {
  const met = [...games('French Defense: Exchange', 'white', 3), ...games('French Defense: Winawer', 'white', 2), ...games('Ponziani Opening', 'white', 9)];
  expect(toLearn(met, []).slice(0, 2)).toEqual([
    { name: 'Ponziani Opening', side: 'white' },
    { name: 'French Defense', side: 'white' },
  ]);
});

test('one game is no habit, and a catch-all name is no subject', () => {
  const met = [...games('Bird Opening', 'black', 1), ...games("King's Pawn Opening", 'white', 30), ...games(null, 'white', 5)];
  expect(toLearn(met, [])[0]).toEqual({ name: 'Italian Game', side: 'white' });
});

test('each is offered once, and not when there is a lesson on it', () => {
  const offered = toLearn([...games('Italian Game', 'white', 4), ...games('Italian Game', 'black', 3)], [{ name: 'Scotch Game', side: 'white' }]).map((one) => one.name);
  expect(offered.filter((name) => name === 'Italian Game')).toHaveLength(1);
  expect(offered).not.toContain('Scotch Game');
});

test('the request is in the words a player would use', () => {
  expect(lessonRequest({ name: 'Caro-Kann Defense', side: 'black' })).toBe('Teach me the Caro-Kann Defense as Black.');
});
