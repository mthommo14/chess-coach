import { latest, type Answer } from './latest';

/** Answers when it is told to, like a server that takes its time. */
function slowServer() {
  const asked: { words: string; signal: AbortSignal; answer: (data: string) => void; fail: () => void }[] = [];
  const told: (Answer<string> | null)[] = [];
  const box = latest<string>(
    (words, signal) => new Promise((resolve, reject) => asked.push({ words, signal, answer: resolve, fail: () => reject(new Error('not there')) })),
    (answer) => told.push(answer),
  );
  return { asked, told, box };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('somebody who types a word is asked about once', async () => {
  const { asked, told, box } = slowServer();
  for (const words of ['v', 'vi', 'vie', 'vie ']) box.type(words);
  await jest.advanceTimersByTimeAsync(1000);
  expect(asked.map((one) => one.words)).toEqual(['vie']);
  asked[0]!.answer('Vienna');
  await jest.advanceTimersByTimeAsync(0);
  expect(told).toEqual([{ words: 'vie', data: 'Vienna' }]);
});

test('an answer that was overtaken does not count', async () => {
  const { asked, told, box } = slowServer();
  box.type('vie');
  await jest.advanceTimersByTimeAsync(1000);
  box.type('caro');
  await jest.advanceTimersByTimeAsync(1000);
  expect(asked[0]!.signal.aborted).toBe(true);
  asked[1]!.answer('Caro-Kann');
  asked[0]!.answer('Vienna');
  await jest.advanceTimersByTimeAsync(0);
  expect(told).toEqual([{ words: 'caro', data: 'Caro-Kann' }]);
});

test('nothing is asked about no words, or after it was closed', async () => {
  const { asked, told, box } = slowServer();
  box.type('vie');
  box.type('');
  box.type('caro');
  box.stop();
  await jest.advanceTimersByTimeAsync(1000);
  expect(asked).toEqual([]);
  expect(told).toEqual([null]);
});

test('a server that does not answer is no error: there is only nothing from it', async () => {
  const { asked, told, box } = slowServer();
  box.type('vie');
  await jest.advanceTimersByTimeAsync(1000);
  asked[0]!.fail();
  await jest.advanceTimersByTimeAsync(0);
  expect(told).toEqual([null]);
});
