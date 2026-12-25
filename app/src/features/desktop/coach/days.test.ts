import { daysOf } from './days';
import type { Entry } from './messages';

const NOW = new Date('2026-07-23T12:00:00Z');
const asks = (id: string, createdAt: string) => ({ kind: 'item', item: { kind: 'user', id, text: id, createdAt } }) as unknown as Entry;
const says = (id: string, createdAt: string) => ({ kind: 'item', item: { kind: 'assistant', id, createdAt, status: 'done', parts: [] } }) as unknown as Entry;
const days = (...entries: Entry[]) => [...daysOf(entries, NOW)];

test('a talk of today has no heading', () => {
  expect(days(asks('a', '2026-07-23T09:00:00Z'), says('b', '2026-07-23T09:01:00Z'))).toEqual([]);
});

test('each day stands over its first question', () => {
  expect(days(asks('a', '2026-07-02T09:00:00Z'), says('b', '2026-07-02T09:01:00Z'), asks('c', '2026-07-02T09:05:00Z'), asks('d', '2026-07-22T09:00:00Z'), asks('e', '2026-07-23T09:00:00Z'))).toEqual([
    ['a', '2 July'], ['d', 'Yesterday'], ['e', 'Today'],
  ]);
});

test('a question that stands beside an earlier move of the game begins no day', () => {
  expect(days(asks('late', '2026-07-23T09:00:00Z'), asks('early', '2026-07-02T09:00:00Z'), asks('last', '2026-07-23T10:00:00Z'))).toEqual([]);
});

test('without a time there is no day', () => {
  expect(days(asks('a', ''))).toEqual([]);
});
