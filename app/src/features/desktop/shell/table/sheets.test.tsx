import { doing, draw, press, type Drawn } from '../../../../../dev/fake-page';
import { frame, hand, newHand, pull } from '../../../../../dev/fake-hand';

import { planOf, TALK, UNMOVED, type Frame, type Lying, type Moved } from '../../geometry';
import { Grip } from './Grip';
import { kept, useKept } from './kept';
import { SheetHead } from './SheetHead';
import { layList, toggleBoth, toggleSheet } from './sheets';
import { thing, useTable } from './things';
import { Tongue } from './Tongue';

const WINDOW: Frame = { width: 1440, height: 900 };
const NOTHING: Lying = {};
const TWO: Lying = { two: 'r' };
let page: Drawn;

/** The table with its two sheets, as the page lays it (shell/Workspace.tsx). */
function Table({ window: size = WINDOW, lying = NOTHING }: { readonly window?: Frame; readonly lying?: Lying }) {
  const moved = useKept();
  const plan = planOf(size, lying, moved);
  useTable(plan, lying, moved);
  const { talk, tongueTalk, tongueScore } = plan.things;
  return (
    <>
      <main ref={thing('board')} id="board" tabIndex={-1}><i data-square="a1" tabIndex={0} /></main>
      <nav data-sheet="list"><button type="button">A thread</button></nav>
      <section ref={thing('talk')} data-sheet="talk"><SheetHead of="talk" side={moved.talk.side} title={<h1>Talk</h1>} /></section>
      <section ref={thing('score')} data-sheet="score"><SheetHead of="score" side={moved.score.side} title={<h2>Scoresheet</h2>} /></section>
      <Grip of="talk" size={talk?.w ?? 0} flat={false} />
      {tongueTalk ? <Tongue of="talk" side={moved.talk.side} /> : null}
      {tongueScore ? <Tongue of="score" side={moved.score.side} /> : null}
    </>
  );
}

beforeEach(() => {
  newHand();
  doing(() => kept.set(UNMOVED));
  page = draw(<Table />);
});
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

const find = <T extends HTMLElement>(what: string) => page.box.querySelector<T>(what)!;
const sheet = (name: 'talk' | 'score') => find(`[data-sheet="${name}"]`);
/** Where a thing is drawn. */
const place = (node: HTMLElement) => /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(node.style.transform)!.slice(1).map(Number);
const lies = (name: 'talk' | 'score') => planOf(WINDOW, NOTHING, kept.get()).things[name]!;

test('a sheet goes over the edge and comes back, and whoever was in it with the keyboard goes along', () => {
  const button = sheet('score').querySelector<HTMLElement>('.put-away')!;
  button.focus();
  doing(() => button.click());
  expect(sheet('score').hasAttribute('data-away')).toBe(true);
  expect(document.activeElement).toBe(find('[data-tongue="score"]'));
  doing(() => find('[data-tongue="score"]').click());
  expect(sheet('score').hasAttribute('data-away')).toBe(false);
  expect(find('[data-tongue]')).toBeNull();
  expect(document.activeElement).toBe(button);
  // Whoever is somewhere else stays there.
  find('main').focus();
  doing(() => toggleSheet('talk'));
  expect(kept.get().talk.open).toBe(false);
  expect(document.activeElement).toBe(find('main'));
});

test('whoever was in the list goes on at the board when it goes away, because it leaves nothing behind to bring it back', () => {
  doing(() => toggleSheet('list'));
  press('Tab');
  find('nav button').focus();
  press('b', { ctrlKey: true });
  doing(() => toggleSheet('list'));
  expect(kept.get().list.open).toBe(false);
  expect(document.activeElement).toBe(find('[data-square]'));
});

test('the board alone, and then everything as it lay before', () => {
  doing(() => toggleSheet('score'));
  doing(toggleBoth);
  expect([kept.get().talk.open, kept.get().score.open]).toEqual([false, false]);
  doing(toggleBoth);
  expect([kept.get().talk.open, kept.get().score.open]).toEqual([true, false]);
});

test('in a hand no key moves a sheet, and on a page only the list', () => {
  page.again(<Table window={{ width: 390, height: 844 }} />);
  for (const name of ['talk', 'score', 'list'] as const) doing(() => toggleSheet(name));
  doing(toggleBoth);
  expect(kept.get()).toEqual(UNMOVED);
  page.again(<Table lying={{ page: 'board' }} />);
  doing(() => toggleSheet('talk'));
  doing(toggleBoth);
  expect(kept.get()).toEqual(UNMOVED);
  doing(() => toggleSheet('list'));
  expect(kept.get().list.open).toBe(true);
});

test('a sheet is carried by its head: it stays under the hand, the talk makes room, and it is kept when it is let go', () => {
  const [from, board] = [lies('score'), place(find('main'))];
  pull(sheet('score').querySelector('h2')!, [from.x + 40, from.y + 20], [1200, 200]);
  // It has the width that it would have there, and the hand keeps the same part of its head.
  expect(place(sheet('score'))[1]).toBe(180);
  expect(place(sheet('score'))[0]).toBeGreaterThan(1200 - Number.parseInt(sheet('score').style.width, 10));
  expect(place(sheet('score'))[0]).toBeLessThan(1200);
  // The talk goes under it. Its place at the left is left free, so the board stays where it is.
  expect(place(sheet('talk'))[1]).toBeGreaterThan(180);
  expect(place(find('main'))).toEqual(board);
  expect(kept.get()).toEqual(UNMOVED);
  hand('pointerup', 1200, 200);
  expect(kept.get()).toMatchObject({ score: { side: 'r', open: true }, first: 'score' });
  expect(place(sheet('score'))).toEqual([lies('score').x, lies('score').y]);
});

test('Escape puts it back, and so does a hand that brings it back', () => {
  const [from, board] = [lies('score'), place(find('main'))];
  const head = sheet('score').querySelector('h2')!;
  pull(head, [from.x + 40, from.y + 20], [1200, 200]);
  expect(press('Escape')).toBe(false);
  expect([place(sheet('score')), place(find('main'))]).toEqual([[from.x, from.y], board]);
  hand('pointerup', 1200, 200);
  pull(head, [from.x + 40, from.y + 20], [1200, 200]);
  hand('pointermove', from.x + 60, from.y + 60, 100);
  frame();
  hand('pointerup', from.x + 60, from.y + 60);
  expect(kept.get()).toEqual(UNMOVED);
  expect(place(sheet('score'))).toEqual([from.x, from.y]);
});

test('let go at the edge of the window it goes over it, and comes back to the side where it was', () => {
  const from = lies('talk');
  pull(sheet('talk').querySelector('h1')!, [from.x + 40, from.y + 20], [1436, 300]);
  hand('pointerup', 1436, 300);
  expect(kept.get().talk).toMatchObject({ open: false, side: 'r' });
  doing(() => find('[data-tongue="talk"]').click());
  expect(kept.get().talk).toMatchObject({ open: true, side: 'r' });
});

test('a press on the head is a press, and a button in it is no handle', () => {
  const from = lies('talk');
  pull(sheet('talk').querySelector('.put-away')!, [from.x + 380, from.y + 20], [200, 300]);
  hand('pointerup', 200, 300);
  hand('pointerdown', from.x + 40, from.y + 20, 10, {}, sheet('talk').querySelector('h1')!);
  hand('pointermove', from.x + 44, from.y + 22);
  frame();
  hand('pointerup', from.x + 44, from.y + 22);
  expect(kept.get()).toEqual(UNMOVED);
  expect(place(sheet('talk'))).toEqual([from.x, from.y]);
});

test('an edge is under the hand that pulls it, and is only kept when it is let go', () => {
  const from = lies('talk');
  const grip = find('.grip');
  pull(grip, [from.x - 10, 400], [from.x - 110, 400]);
  expect(Math.abs(place(sheet('talk'))[0]! - (from.x - 100))).toBeLessThanOrEqual(1);
  expect(kept.get()).toEqual(UNMOVED);
  // The styles hear of it, so that the board is only stretched on the way.
  expect(document.documentElement.dataset.pulls).toBe('edge');
  hand('pointerup', from.x - 110, 400);
  expect(document.documentElement.dataset.pulls).toBeUndefined();
  expect(kept.get().talk.w).toBe(Number.parseInt(sheet('talk').style.width, 10));
  expect(kept.get().talk.w).toBeGreaterThan(from.w);
  doing(() => grip.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  expect(kept.get().talk.w).toBeNull();
});

test('a sheet that gets no narrower goes over the edge with the hand, comes back when that turns round, and goes for good when it is let go there', () => {
  const from = lies('talk');
  const grip = find('.grip');
  const boardWith = (talk: Partial<Moved['talk']>) => planOf(WINDOW, NOTHING, { ...UNMOVED, talk: { ...UNMOVED.talk, ...talk } }).things.board!.x;
  const away = () => sheet('talk').hasAttribute('data-away');
  const go = (x: number) => {
    hand('pointermove', x, 400, 100);
    frame();
  };
  pull(grip, [from.x - 10, 400], [from.x + 300, 400]);
  expect(Math.abs(place(sheet('talk'))[0]! - (from.x + 310))).toBeLessThanOrEqual(1);
  expect(sheet('talk').style.width).toBe(`${TALK.least}px`);
  // The board is on its way into the middle, and there once the whole sheet is over the edge.
  expect(place(find('main'))[0]).toBeGreaterThan(boardWith({ w: TALK.least }) + 100);
  expect(place(find('main'))[0]).toBeLessThan(boardWith({ open: false }));
  go(WINDOW.width - 10);
  expect(place(find('main'))[0]).toBe(boardWith({ open: false }));
  expect([away(), document.documentElement.dataset.pulls]).toEqual([false, 'gone']);
  expect(kept.get()).toEqual(UNMOVED);
  go(from.x + 40);
  expect(away()).toBe(false);
  expect(Math.abs(place(sheet('talk'))[0]! - (from.x + 50))).toBeLessThanOrEqual(1);
  go(from.x + 320);
  hand('pointerup', from.x + 320, 400);
  expect(away()).toBe(true);
  // Brought back it is as wide as is best.
  expect(kept.get().talk).toEqual({ ...UNMOVED.talk, open: false });
});

test('a sheet that was put away is pulled in again by what looks out of it, and goes back with a hand that turns round', () => {
  doing(() => toggleSheet('talk'));
  const [before, board] = [kept.get(), place(find('main'))];
  const tongue = find('[data-tongue="talk"]');
  // Its edge is under the hand, and the board makes room for as much of it as is there.
  pull(tongue, [1434, 170], [1340, 170]);
  expect(sheet('talk').hasAttribute('data-away')).toBe(false);
  expect([place(sheet('talk'))[0], sheet('talk').style.width]).toEqual([1340, `${TALK.least}px`]);
  const some = place(find('main'))[0]!;
  expect(some).toBeLessThan(board[0]! - 40);
  hand('pointermove', 1000, 170, 100);
  frame();
  expect(Math.abs(place(sheet('talk'))[0]! - 1000)).toBeLessThanOrEqual(1);
  expect(place(find('main'))[0]).toBeLessThan(some - 80);
  expect(kept.get()).toBe(before);
  // Back at the edge it is not wanted, and the end of the pull is no press.
  hand('pointermove', 1430, 170, 100);
  frame();
  hand('pointerup', 1430, 170);
  doing(() => tongue.click());
  expect(kept.get()).toBe(before);
  expect(sheet('talk').hasAttribute('data-away')).toBe(true);
  pull(tongue, [1434, 170], [1000, 170]);
  hand('pointerup', 1000, 170);
  expect(kept.get().talk).toMatchObject({ open: true, side: 'r', w: Number.parseInt(sheet('talk').style.width, 10) });
  expect(find('[data-tongue="talk"]')).toBeNull();
});

test('where the scoresheet lies over the coach, that has no way over the edge with the hand, and everything goes when it does', () => {
  const low: Frame = { width: 1280, height: 800 };
  page.again(<Table window={low} />);
  const [least, board] = [planOf(low, NOTHING, { ...UNMOVED, talk: { ...UNMOVED.talk, w: TALK.least } }).things, () => place(find('main'))[0]];
  const from = planOf(low).things.talk!;
  pull(find('.grip'), [from.x, 700], [least.talk!.x + 60, 700]);
  expect([place(sheet('talk'))[0], board()]).toEqual([least.talk!.x, least.board!.x]);
  hand('pointermove', least.talk!.x + 200, 700, 100);
  frame();
  expect(sheet('talk').hasAttribute('data-away')).toBe(true);
  expect(board()).toBe(planOf(low, NOTHING, { ...UNMOVED, talk: { ...UNMOVED.talk, open: false }, newest: 'score' }).things.board!.x);
  // By what looks out of it, it comes from under the edge first, and the board makes room when it is wide enough to be read.
  hand('pointerup', least.talk!.x + 200, 700);
  const alone = board();
  pull(find('[data-tongue="talk"]'), [1274, 170], [1200, 170]);
  expect([place(sheet('talk'))[0], board()]).toEqual([1200, alone]);
  hand('pointermove', 900, 170, 100);
  frame();
  expect(board()).toBeLessThan(alone!);
  hand('pointerup', 900, 170);
});

test('a sheet that was only taken by what looks out of it comes with the next press, also with one of a key', () => {
  doing(() => toggleSheet('talk'));
  const tongue = find('[data-tongue="talk"]');
  pull(tongue, [1434, 170], [1000, 170]);
  press('Escape');
  frame();
  hand('pointerup', 1000, 170);
  doing(() => tongue.click());
  expect(kept.get().talk.open).toBe(false);
  tongue.focus();
  press('Enter');
  doing(() => tongue.click());
  expect(kept.get().talk).toEqual(UNMOVED.talk);
});

test.each(['r', 'l'] as const)('the scoresheet is pulled in under two boards, where it has no edge, and keeps no width from that (%s)', (two) => {
  const lying: Lying = { two };
  page.again(<Table lying={lying} />);
  doing(() => toggleSheet('score'));
  const under = planOf(WINDOW, lying, { ...kept.get(), score: UNMOVED.score }).things.score!;
  for (const to of [60, 300, 900]) {
    doing(() => kept.set({ ...UNMOVED, score: { ...UNMOVED.score, open: false } }));
    pull(find('[data-tongue="score"]'), [6, 300], [to, 300]);
    expect([place(sheet('score')), sheet('score').style.width]).toEqual([[under.x, under.y], `${under.w}px`]);
    hand('pointerup', to, 300);
    expect(kept.get()).toEqual({ ...UNMOVED, newest: 'score' });
  }
  // Beside one board it is as wide as if nobody had touched it.
  page.again(<Table />);
  expect(sheet('score').style.width).toBe(`${planOf(WINDOW).things.score!.w}px`);
});

test.each([
  // Window, and the talk while each of the two boards has 400.
  [1280, 720, 392],
  [1440, 900, 552],
])('beside two boards on %i by %i the coach stays on the table however wide a hand or a key makes it', (width, height, most) => {
  const size: Frame = { width, height };
  page.again(<Table window={size} lying={TWO} />);
  // It is not the one that was opened last, so it would be the first to go.
  doing(() => toggleSheet('score'));
  doing(() => toggleSheet('score'));
  const from = planOf(size, TWO, kept.get()).things.talk!;
  const grip = find('.grip');
  const now = () => [sheet('talk').hasAttribute('data-away'), Number.parseInt(sheet('talk').style.width, 10)];
  pull(grip, [from.x - 10, 400], [from.x - 11, 400]);
  expect(now()).toEqual([false, from.w + 1]);
  hand('pointermove', from.x - 600, 400, 100);
  frame();
  expect(now()).toEqual([false, most]);
  hand('pointerup', from.x - 600, 400);
  expect([...now(), kept.get().talk.w]).toEqual([false, most, most]);
  press('ArrowLeft', {}, grip);
  expect(now()).toEqual([false, most]);
  press('ArrowRight', {}, grip);
  expect(now()).toEqual([false, most - 16]);
});

test('the arrow keys pull it as well, and Enter gives the best size', () => {
  const from = lies('talk');
  const grip = find('.grip');
  expect(press('ArrowLeft', {}, grip)).toBe(false);
  press('ArrowLeft', {}, grip);
  expect(place(sheet('talk'))[0]).toBe(from.x - 32);
  // Up and down are not its own, and stay with the page.
  expect(press('ArrowUp', {}, grip)).toBe(true);
  press('Enter', {}, grip);
  expect(kept.get().talk.w).toBeNull();
});

test('whoever was in a sheet is at the board while that is alone, and in the sheet again after it', () => {
  const button = sheet('talk').querySelector<HTMLElement>('.put-away')!;
  doing(() => button.focus());
  press('j', { ctrlKey: true });
  doing(toggleBoth);
  expect(document.activeElement?.closest('#board')).not.toBeNull();
  doing(toggleBoth);
  expect(document.activeElement).toBe(button);
});

test('the list of a phone takes the focus when it comes, and gives it back', () => {
  const shows = jest.fn();
  const button = sheet('talk').querySelector<HTMLElement>('.put-away')!;
  doing(() => button.focus());
  find('nav button').setAttribute('aria-current', 'true');
  doing(() => layList(true, shows));
  expect(document.activeElement).toBe(find('nav button'));
  doing(() => layList(false, shows));
  expect(document.activeElement).toBe(button);
  expect(shows.mock.calls).toEqual([[true], [false]]);
});
