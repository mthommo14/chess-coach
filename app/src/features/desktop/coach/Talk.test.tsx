import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import { chatReducer, INITIAL_CHAT_STATE, type ChatAction, type ChatState } from '@/features/chat/chatReducer';

import type { Choices } from '../store/model';
import { sayWords } from '../store/words';
import { entriesOf } from './messages';
import { Talk } from './Talk';

// What a screen reader says of the talk: whatever is put into a place for words to be read out, once it is there.
let page: Drawn;
let heard: string[];
let stop: () => void;

const LONG = 'Your pawn goes to e4, takes space in the middle and lets the bishop and the queen out.';
const NEXT: Choices = { prompt: 'What next?', options: [{ label: 'Show me what comes next', message: 'Show me what comes next.', detail: null, start: null }] };
const nothing = () => undefined;
const HANDS = { show: nothing, play: nothing, stand: nothing, replay: nothing, side: 'white', openSet: nothing, openLesson: nothing, again: nothing, hear: nothing } as const;

const talk = (chat: ChatState, choices: Choices | null = null) => (
  <Talk phone={false} chat={chat} read entries={entriesOf(chat.items, [])} choices={choices} answers={null} step={null} lines={[]} onBoard={() => false} hands={HANDS} />
);

/** Whoever listens hears a text that is new, and nothing when one goes away. */
function listen(box: HTMLElement) {
  const said: string[] = [];
  const watch = new MutationObserver((changes) => {
    for (const { type, target, addedNodes } of changes) {
      if (!(target instanceof Element ? target : target.parentElement!).closest('[aria-live]')) continue;
      const news = type === 'characterData' ? [target] : [...addedNodes];
      said.push(...news.map((node) => node.textContent!.trim()).filter(Boolean));
    }
  });
  watch.observe(box, { subtree: true, childList: true, characterData: true });
  stop = () => watch.disconnect();
  return said;
}

/** The page has said what there was to say by now, and so much time went by. */
async function pass(ms = 0) {
  await Promise.resolve();
  doing(() => jest.advanceTimersByTime(ms));
  await Promise.resolve();
}

const on = (chat: ChatState, ...actions: ChatAction[]) => actions.reduce(chatReducer, chat);
const step = (text: string, id = 's1'): ChatAction => ({ type: 'said', items: [{ ...sayWords(id, text, ''), local: 0 }] });
const asks = (text: string): ChatAction => ({ type: 'turn_started', user: { kind: 'user', id: `u ${text}`, text, createdAt: '' }, assistantId: `a ${text}`, now: '' });
const event = (what: Extract<ChatAction, { type: 'event' }>['event']): ChatAction => ({ type: 'event', event: what, partId: 'p' });

beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(globalThis, {
    // The listeners of jsdom take only jsdom's own.
    AbortController: window.AbortController,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  });
  page = draw(talk(INITIAL_CHAT_STATE));
  heard = listen(page.box);
});
afterEach(() => {
  stop();
  page.end();
  jest.useRealTimers();
});

test('on a phone a clue does not take the place of what was said of the try above it, and a word by itself is where to read', () => {
  const chat = on(INITIAL_CHAT_STATE, step('Look at the king.', 'clue'));
  const starts = (phone: boolean, tried?: { puzzle: string; count: number }) => {
    const told = { id: 'stands', spot: null, parts: ['That takes you from 81% to 23%.'], tried };
    page.again(<Talk phone={phone} chat={chat} read entries={[{ kind: 'told', row: told }, ...entriesOf(chat.items, [])]} choices={null} answers={null} step={null} lines={[]} onBoard={() => false} hands={HANDS} />);
    return [...page.box.querySelectorAll('[data-starts]')].map((one) => one.textContent);
  };
  const both = ['That takes you from 81% to 23%.', 'Look at the king.'];
  expect(starts(true, { puzzle: 'a', count: 2 })).toEqual(both.slice(0, 1));
  expect(starts(true)).toEqual(both);
  expect(starts(false, { puzzle: 'a', count: 2 })).toEqual(both);
});

test('the words of a step are read out when it begins, and when it is over only what can be pressed', async () => {
  const began = on(INITIAL_CHAT_STATE, step(LONG));
  page.again(talk(began));
  await pass(300);
  expect(heard).toEqual([LONG]);
  page.again(talk(began, NEXT));
  await pass(20_000);
  expect(heard).toEqual([LONG, 'What next? 1: Show me what comes next.']);
  // It took so long to play that its words were read long ago.
  page.again(talk(on(began, step('Their pawn goes to e5.', 's2'))));
  await pass(20_000);
  page.again(talk(on(began, step('Their pawn goes to e5.', 's2')), NEXT));
  await pass();
  expect(heard.slice(2)).toEqual(['Their pawn goes to e5.', 'What next? 1: Show me what comes next.']);
});

test('an answer is read out once it is whole, and after one that did not come the last words are not read again', async () => {
  const began = on(INITIAL_CHAT_STATE, step(LONG));
  page.again(talk(began));
  await pass(300);
  const asked = on(began, asks('Why?'));
  page.again(talk(asked));
  await pass(300);
  page.again(talk(on(asked, event({ event: 'text_delta', data: { text: 'Because it is ' } }))));
  await pass(300);
  expect(heard).toEqual([LONG, 'The coach is thinking.']);
  page.again(talk(on(asked, event({ event: 'text_delta', data: { text: 'Because it is free.' } }), event({ event: 'done', data: {} }))));
  await pass(300);
  expect(heard.slice(2)).toEqual(['Because it is free.']);

  const failed = on(asked, { type: 'turn_failed', code: 'conflict', message: 'The coach is busy.' });
  page.again(talk(asked));
  await pass(300);
  heard.length = 0;
  page.again(talk(failed));
  await pass(300);
  expect(heard).toEqual([]);
});

test('whoever goes along the talk with the keyboard keeps their place when what they pressed is gone', () => {
  const long = asks('a '.repeat(300));
  const failed = { ...on(INITIAL_CHAT_STATE, long), error: { code: 'x', message: 'It did not work.', retryOf: 'q' } } as unknown as ChatState;
  page.again(talk(failed));
  const list = page.box.querySelector<HTMLElement>('.talk')!;
  const named = (name: string) => [...list.querySelectorAll('button')].find((one) => one.textContent === name);
  const at = () => document.activeElement as HTMLElement;
  doing(() => list.focus());
  press('Home');
  press('ArrowRight');
  expect(at()).toBe(named('Show all of it'));
  doing(() => at().click());
  expect(at()).toBe(list.firstElementChild);
  doing(() => named('Try again')!.focus());
  page.again(talk({ ...failed, error: null }));
  expect(at().closest('.talk > li')).not.toBeNull();
  // And out of it the Tab key finds its way in again.
  doing(() => at().blur());
  expect(list.tabIndex).toBe(0);
});
