import { parseRoute, routeUrl, type Route } from './route';

test.each<Route>([
  { view: 'coach' },
  { view: 'games' },
  { view: 'review', game: '143211223344', ply: 13 },
  { view: 'play', game: '143211223344', ply: 13 },
  { view: 'play', fen: '8/8/8/8/8/4k3/4p3/4K3 w - - 0 1' },
  { view: 'play', game: '143211223344', ply: 13, sim: 'sim_1' },
  { view: 'solve', set: 'set_1' },
  { view: 'solve', set: 'set_1', game: '143211223344', ply: 13 },
  { view: 'lesson', lesson: 'lesson_1' },
  { view: 'ai-games' },
  { view: 'ai-games', ai: '2026-12-22-one-vs-other', ply: 67 },
])('an address leads back to the same screen: %j', (route) => {
  const url = new URL(routeUrl(route), 'http://localhost');
  expect(parseRoute(url.pathname, url.search)).toEqual(route);
});

test('an address with something missing goes to the list it belongs to', () => {
  expect(parseRoute('/', '?view=review')).toEqual({ view: 'games' });
  expect(parseRoute('/', '?view=play&game=1')).toEqual({ view: 'games', });
  expect(parseRoute('/', '?view=solve')).toEqual({ view: 'puzzles' });
  expect(parseRoute('/', '?view=nonsense')).toEqual({ view: 'coach' });
  expect(parseRoute('/sets', '')).toEqual({ view: 'puzzles' });
  expect(parseRoute('/', '?view=review&game=1&ply=-4')).toEqual({ view: 'review', game: '1' });
});
