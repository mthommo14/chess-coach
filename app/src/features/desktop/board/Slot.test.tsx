import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import { ICONS, type IconName } from '../icons';
import { Graph, Tally } from './Slot';
import type { TallyRow } from './slots';

const ROWS: readonly TallyRow[] = [
  { number: 1, about: '1450', went: 'yes', reached: true },
  { number: 2, about: 'Your game', went: 'no', reached: true },
  { number: 3, about: '1520', went: 'skipped', reached: true },
  { number: 4, about: '', went: null, reached: true },
  { number: 5, about: '1600', went: null, reached: false },
];

let page: Drawn;
afterEach(() => page.end());

const rows = () => [...page.box.querySelectorAll('button')];

test('the line at the move on the board comes with the shape of the game, and never stands there alone', () => {
  const graph = (shares: readonly number[]) => <Graph course={{ shares, total: 2, moments: [], names: ['1.e4', '1...e5'] }} orientation="white" ply={2} onSeek={() => undefined} />;
  page = draw(graph([50]));
  expect(page.box.querySelector('.here')).toBeNull();
  page.again(graph([50, 54, 52]));
  expect(page.box.querySelector('svg + .here')).not.toBeNull();
});

test('the graph says the move at which it is, what it was, and the chance that White has after it', () => {
  const moments = [{ ply: 2, grade: 'blunder', name: '1...e5, blunder' }] as const;
  const at = (ply: number) => <Graph course={{ shares: [50, 53.4, 71.6], total: 3, moments, names: ['1.e4', '1...e5', '2.Qh5'] }} orientation="white" ply={ply} onSeek={() => undefined} />;
  page = draw(at(0));
  const says = () => page.box.querySelector('[role=slider]')!.getAttribute('aria-valuetext');
  expect(says()).toBe('The start, White 50%');
  page.again(at(1));
  expect(says()).toBe('1.e4, White 53%');
  page.again(at(2));
  expect(says()).toBe('1...e5, blunder, White 72%');
  expect(page.box.querySelector<HTMLElement>('.moment')!.dataset.tip).toBe('1...e5, blunder, White 72%');
  // Stockfish has not come so far.
  page.again(at(3));
  expect(says()).toBe('2.Qh5');
});

test('the graph says a mate as the bar does, without a percent sign', () => {
  page = draw(<Graph course={{ shares: [50, 100, 0], total: 2, moments: [], names: ['1.e4', '1...e5'] }} orientation="white" ply={1} onSeek={() => undefined} />);
  expect(page.box.querySelector('[role=slider]')!.getAttribute('aria-valuetext')).toBe('1.e4, White 100');
});

test('each puzzle of a set says what it is and how it went, and the one on the board is marked', () => {
  page = draw(<Tally rows={ROWS} now={3} count="Puzzle 4 of 5" onOpen={() => undefined} />);
  expect(page.box.querySelector('.count')?.textContent).toBe('Puzzle 4 of 5');
  expect(rows().map((one) => one.getAttribute('aria-label'))).toEqual(['Puzzle 1, rated 1450, solved first time', 'Puzzle 2, your game, not solved first time', 'Puzzle 3, rated 1520, skipped', 'Puzzle 4', 'Puzzle 5, rated 1600']);
  expect(rows().map((one) => one.getAttribute('aria-current'))).toEqual([null, null, null, 'true', null]);
});

test('one that ended with another good move has a sign of its own, and no tick', () => {
  const rows = (['yes', 'good', 'no', 'skipped'] as const).map((went, index) => ({ number: index + 1, about: '1500', went, reached: true }));
  page = draw(<Tally rows={rows} now={3} count="" onOpen={() => undefined} />);
  const signOf = (row: Element) => {
    const path = row.querySelector('svg path')?.getAttribute('d');
    return path && (Object.keys(ICONS) as IconName[]).find((name) => ICONS[name].includes(path));
  };
  expect([...page.box.querySelectorAll('button')].map(signOf)).toEqual(['check', 'thumbs-up', 'x', undefined]);
  expect(page.box.querySelectorAll('button')[1]!.getAttribute('aria-label')).toBe('Puzzle 2, rated 1500, ended with another good move');
});

test('beside the count stands what is to be said of the position', () => {
  page = draw(<Tally rows={ROWS} now={3} count="Puzzle 4 of 5" onOpen={() => undefined}><span>Queens are off</span></Tally>);
  expect([...page.box.querySelectorAll('.count > span')].map((one) => one.textContent)).toEqual(['Puzzle 4 of 5', 'Queens are off']);
});

test('a press opens one again, and one that nobody has come to yet cannot be opened', () => {
  const onOpen = jest.fn();
  page = draw(<Tally rows={ROWS} now={3} count="" onOpen={onOpen} />);
  doing(() => rows()[1]!.click());
  doing(() => rows()[4]!.click());
  expect(onOpen.mock.calls).toEqual([[1]]);
  expect(rows()[4]!.disabled).toBe(true);
});

test('the list is one stop of the Tab key, at the puzzle on the board, and the arrow keys go through those that can be opened', () => {
  page = draw(<Tally rows={ROWS} now={3} count="" onOpen={() => undefined} />);
  expect(rows().map((one) => one.tabIndex)).toEqual([-1, -1, -1, 0, 0]);
  expect(rows()[4]!.dataset.stop).toBeUndefined();
  rows()[3]!.focus();
  press('ArrowRight');
  expect(document.activeElement).toBe(rows()[3]);
  press('Home');
  expect(document.activeElement).toBe(rows()[0]);
});

test('a set that was solved on another computer has no rows', () => {
  page = draw(<Tally rows={[]} now={-1} count="2 of 3 solved first time" onOpen={() => undefined} />);
  expect(page.box.querySelector('ol')).toBeNull();
  expect(page.box.textContent).toBe('2 of 3 solved first time');
});
