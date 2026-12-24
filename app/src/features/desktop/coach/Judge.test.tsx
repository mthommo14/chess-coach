import { renderToStaticMarkup } from 'react-dom/server';

import type { AssistantItem, AssistantPart } from '@/features/chat/chatReducer';

import { canBeJudged, Judge } from './Judge';

const drawn = (heard: Parameters<typeof Judge>[0]['heard']) => renderToStaticMarkup(<Judge heard={heard} onSay={() => undefined} />);
const choices = (html: string) => [...html.matchAll(/role="(menuitem\w*)"(?: aria-checked="(\w+)")?[^>]*><span[^>]*>([^<]+)/g)].map(([, role, on, label]) => [role, on, label]);

test('it asks, with three answers and nothing to take back', () => {
  const html = drawn(null);
  expect(html).toContain('>Did this help?</button>');
  expect(choices(html)).toEqual([
    ['menuitemradio', 'false', 'Yes, it helped'],
    ['menuitemradio', 'false', 'No, it is not right'],
    ['menuitemradio', 'false', 'No, I asked something else'],
  ]);
  expect(html).not.toContain('Say why');
});

test('what was said stands there, can be changed and can be taken back', () => {
  const helped = drawn({ verdict: 'helped', words: null });
  expect(helped).toContain('It helped</button>');
  expect(helped).not.toContain('Say why');
  expect(choices(helped).map(([, on, label]) => [on, label])).toEqual([['true', 'Yes, it helped'], ['false', 'No, it is not right'], ['false', 'No, I asked something else'], [undefined, 'Take it back']]);
  expect(drawn({ verdict: 'wrong', words: null })).toContain('<button type="button">Say why</button>');
  expect(drawn({ verdict: 'missed', words: 'I meant the bishop' })).toContain('<button type="button" aria-label="Change your line: I meant the bishop">I meant the bishop</button>');
});

test('only an answer of the coach is asked about, and no step of a lesson', () => {
  const answer = (set: Partial<AssistantItem>): AssistantItem => ({ kind: 'assistant', id: 'a', parts: [], createdAt: '2026-12-24T00:00:00Z', status: 'done', ...set });
  const board = (walk: object | null) => ({ kind: 'board', id: 'b', event: { walk } }) as unknown as AssistantPart;
  expect(canBeJudged(answer({}))).toBe(false);
  expect(canBeJudged(answer({ turn: 3, parts: [board(null)] }))).toBe(true);
  expect(canBeJudged(answer({ turn: 3, parts: [board({ id: 'walk1' })] }))).toBe(false);
});
