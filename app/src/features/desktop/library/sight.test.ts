import { visit } from '../drive/actions';
import { freeBoard, type Board } from '../store/model';
import { workspace } from '../store/workspace';
import { hideToast } from '../toast';
import { showSight, type Sight } from './sight';

/** Something to show whose boards come when the test says so. */
function late(id: string) {
  let come: (boards: readonly Board[]) => void = () => undefined;
  const boards = new Promise<readonly Board[]>((done) => (come = done));
  const sight: Sight = { id, boards: () => boards };
  return { sight, come: () => come([freeBoard(`board of ${id}`)]) };
}
const always = () => true;
const onShow = () => workspace.get().look?.boards.map(({ id }) => id) ?? null;

afterAll(() => {
  workspace.keepNow();
  hideToast();
});

test('the boards of what was pointed at come beside the page when they are here', async () => {
  visit('encyclopedia', 'tactics');
  const fork = late('tactics/fork');
  const shown = showSight('encyclopedia', fork.sight, always);
  expect(onShow()).toBeNull();
  fork.come();
  expect(await shown).toBe(true);
  expect(onShow()).toEqual(['board of tactics/fork']);
});

test('an answer that comes late is dropped when the reader has gone on to another note of the same page', async () => {
  visit('encyclopedia', 'tactics');
  const before = onShow();
  const pin = late('tactics/pin');
  const shown = showSight('encyclopedia', pin.sight, always);
  // A note of words alone, which has no boards of its own to take their place.
  visit('encyclopedia', 'tactics/in-words');
  pin.come();
  expect(await shown).toBe(false);
  expect(onShow()).toEqual(before);
});

test.each(['lessons', 'puzzles', 'progress'] as const)('and the same on the page of %s', async (view) => {
  const before = onShow();
  visit(view);
  const first = late('first');
  const shown = showSight(view, first.sight, always);
  visit(view, 'one');
  first.come();
  expect(await shown).toBe(false);
  expect(onShow()).toEqual(before);
});

test('nor does it come when something else was pointed at, or the page was left', async () => {
  const before = onShow();
  visit('lessons');
  const one = late('one');
  const other = showSight('lessons', one.sight, () => false);
  one.come();
  expect(await other).toBe(false);
  const two = late('two');
  const left = showSight('lessons', two.sight, always);
  visit('games');
  two.come();
  expect(await left).toBe(false);
  expect(onShow()).toEqual(before);
});

test('the board of the page before stays until the new one is here, and goes when there is none', async () => {
  visit('lessons');
  const fork = late('fork');
  const shown = showSight('lessons', fork.sight, always);
  fork.come();
  await shown;
  visit('progress');
  const mistake = late('mistake');
  const next = showSight('progress', mistake.sight, always);
  expect(onShow()).toEqual(['board of fork']);
  mistake.come();
  await next;
  expect(onShow()).toEqual(['board of mistake']);
  visit('puzzles');
  expect(await showSight('puzzles', { id: 'none', boards: () => [] }, always)).toBe(false);
  expect(onShow()).toBeNull();
});
