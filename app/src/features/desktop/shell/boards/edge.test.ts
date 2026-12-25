import { ALL, CARD, edgeOf, placeAt, type Edge } from './edge';

const many = (count: number, name: string) => Array.from({ length: count }, (_, index) => `${name}${index}`);
const edge = (width: number, own: number, others: number, set: { on?: string; phone?: boolean; boards?: number } = {}): Edge =>
  edgeOf({ width, phone: set.phone ?? false, own: many(own, 'own'), on: set.on ?? 'own0', others: many(others, 'thread').map((id) => many(set.boards ?? 1, `${id}-`)) });
/** Everything that hangs in front, from the left. */
const row = ({ own, others }: Edge) => [...own, ...others.map((pile) => pile[0]!)];

test('one thread hangs at the left, and eight have room beside it where the window has it', () => {
  expect(row(edge(1440, 1, 0))).toEqual([{ id: 'own0', x: 20, behind: 0 }]);
  expect(edge(1440, 1, 8).others).toHaveLength(7);
  expect(edge(1920, 1, 8).others).toHaveLength(8);
  expect(edge(1100, 1, 8).others).toHaveLength(5);
});

test('nothing hangs over the edge, over another or over the buttons, with any number of them', () => {
  const wrong: string[] = [];
  for (let width = 700; width <= 2600; width += 50) {
    for (const own of [0, 1, 3, 8, 40]) {
      for (const others of [0, 1, 8, 200]) {
        const plan = edge(width, own, others, { boards: 3 });
        const hung = row(plan);
        const own_ = plan.own.length;
        if (hung.some((one, index) => index > 0 && one.x < hung[index - 1]!.x + (index < own_ ? 60 : CARD))) wrong.push(`${width}: ${own} and ${others} hang too close`);
        if (plan.plus + 34 > width - 20 - ALL) wrong.push(`${width}: ${own} and ${others} have no room for something new`);
        if (own > 0 && others > 0 && width >= 1000 && plan.others.length === 0) wrong.push(`${width}: ${own} leave none for the others`);
      }
    }
  }
  expect(wrong).toEqual([]);
});

test('with more boards than have room, those around the one on the table hang there', () => {
  const plan = edge(1440, 40, 8, { on: 'own20' });
  expect(plan.own.length).toBeLessThan(40);
  expect(plan.own.map(({ id }) => id)).toContain('own20');
  expect(edge(1440, 40, 8, { on: 'own39' }).own.at(-1)!.id).toBe('own39');
  expect(edge(1440, 40, 8, { on: 'own0' }).own[0]!.id).toBe('own0');
});

test('the boards of another thread hang behind its first, two of them at most', () => {
  const [pile, next] = edge(1440, 1, 2, { boards: 5 }).others;
  expect(pile!.map(({ id, behind }) => [id, behind])).toEqual([['thread0-0', 0], ['thread0-1', 1], ['thread0-2', 2]]);
  expect(pile!.map(({ x }) => x - pile![0]!.x)).toEqual([0, 5, 10]);
  expect(next![0]!.x).toBe(pile![0]!.x + CARD + 10 + 6);
});

test('two of them are in sight on a phone, and a finger finds the others past the edge', () => {
  const plan = edge(390, 2, 30, { phone: true });
  const inSight = row(plan).filter(({ x }) => x + plan.w <= 390 - 48);
  expect(inSight).toHaveLength(2);
  expect(plan.others).toHaveLength(12);
});

test('two threads and the button for something new are in sight on a phone beside the button for all boards', () => {
  for (const width of [360, 375, 390, 393, 412, 430, 820]) {
    const plan = edge(width, 1, 1, { phone: true });
    expect(row(plan)).toHaveLength(2);
    // The sign stands in the middle of its button.
    expect([width, plan.plus + 26 <= width - 48]).toEqual([width, true]);
    expect(plan.w % 8).toBe(0);
  }
});

test('what is held between two others belongs between them', () => {
  expect([placeAt(10, [88, 230, 372]), placeAt(100, [88, 230, 372]), placeAt(500, [88, 230, 372])]).toEqual([0, 1, 3]);
});
