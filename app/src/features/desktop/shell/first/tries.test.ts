import { tries } from './tries';

/** A server that answers when it is told to: each arrival there is one more player. */
function slowServer() {
  const arrivals: { readonly answer: (player: string) => void; readonly fail: () => void }[] = [];
  const busy: (string | null)[] = [];
  const done: string[] = [];
  const failed: unknown[] = [];
  const arrive = () => new Promise<string>((resolve, reject) => arrivals.push({ answer: resolve, fail: () => reject(new Error('away')) }));
  const visit = tries<string>({ busy: (what) => busy.push(what), done: (player) => done.push(player), failed: (error) => failed.push(error) });
  return { arrivals, busy, done, failed, arrive, visit };
}
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

test('"Try again" that is pressed twice adds one player, and is seen to be busy', async () => {
  const { arrivals, busy, done, failed, arrive, visit } = slowServer();
  expect(visit.go('yes', arrive)).toBe(true);
  arrivals[0]!.fail();
  await settle();
  expect(failed).toHaveLength(1);
  expect(busy).toEqual(['yes', null]);

  expect(visit.again()).toBe(true);
  expect(busy.at(-1)).toBe('yes');
  // The second press, and the page that tries by itself when the server is back.
  expect(visit.again()).toBe(false);
  expect(visit.again()).toBe(false);
  expect(arrivals).toHaveLength(2);
  arrivals[1]!.answer('example_player');
  await settle();
  expect(done).toEqual(['example_player']);
  expect(busy.at(-1)).toBeNull();
});

test('nothing else is begun while a try goes on, and what failed can be tried once more each time', async () => {
  const { arrivals, failed, arrive, visit } = slowServer();
  expect(visit.again()).toBe(false);
  visit.go('yes', arrive);
  expect(visit.go('play', arrive)).toBe(false);
  for (const at of [0, 1]) {
    arrivals[at]!.fail();
    await settle();
    expect(visit.again()).toBe(true);
  }
  expect(arrivals).toHaveLength(3);
  expect(failed).toHaveLength(2);
});

test('an arrival is waited for, whatever is pressed or typed meanwhile: it cannot be taken back, and a second one adds a second player', async () => {
  const { arrivals, busy, done, arrive, visit } = slowServer();
  visit.go('name', arrive, { waited: true });
  // One more letter of the name, or "Back".
  expect(visit.drop()).toBe(false);
  expect(busy).toEqual(['name']);
  expect(visit.go('name', arrive, { waited: true })).toBe(false);
  expect(arrivals).toHaveLength(1);
  arrivals[0]!.answer('example_player');
  await settle();
  expect(done).toEqual(['example_player']);
});

test('an arrival that failed can be given up, and is not tried again by the page after that', async () => {
  const { arrivals, arrive, visit } = slowServer();
  visit.go('name', arrive, { waited: true });
  arrivals[0]!.fail();
  await settle();
  expect(visit.drop()).toBe(true);
  // The page had asked already whether the server is back.
  expect(visit.again()).toBe(false);
  expect(arrivals).toHaveLength(1);
});

test('an answer that somebody did not wait for changes nothing, and the next thing begins at once', async () => {
  const { arrivals, busy, done, arrive, visit } = slowServer();
  visit.go('look', arrive);
  visit.drop();
  expect(busy).toEqual(['look', null]);
  expect(visit.go('look', arrive)).toBe(true);
  arrivals[0]!.answer('the one before');
  await settle();
  expect(done).toEqual([]);
  expect(busy.at(-1)).toBe('look');
  arrivals[1]!.answer('example_player');
  await settle();
  expect(done).toEqual(['example_player']);
});
