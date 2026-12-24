import '../../../../dev/fake-page';

import { followTalk, type Following } from './following';

// A page of the tests has no sizes, so the rows here have theirs by hand: the window shows 400 pixels, and each row stands
// under the one before it.
let seen: number;

let box: HTMLElement;
let list: HTMLElement;
let talk: Following;
let wide: number;
let resized: () => void;
const onAway = jest.fn();

const size = (node: Element, name: string, get: () => number) => Object.defineProperty(node, name, { configurable: true, get });

beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(globalThis, {
    // The listeners of jsdom take only jsdom's own.
    AbortController: window.AbortController,
    ResizeObserver: class {
      constructor(told: () => void) {
        resized = told;
      }
      observe() {}
      disconnect() {}
    },
  });
  wide = 600;
  box = document.body.appendChild(document.createElement('div'));
  list = box.appendChild(document.createElement('ol'));
  seen = 400;
  size(box, 'clientHeight', () => seen);
  size(box, 'clientWidth', () => wide);
  size(box, 'scrollHeight', () => Math.max(seen, bottom(), seen + (Number(/\+ ([\d.]+)px/.exec(list.style.minHeight)?.[1]) || 0)));
  let at = 0;
  const reach = (to: number) => Math.max(0, Math.min(to, box.scrollHeight - seen));
  Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => reach(at), set: (to: number) => (at = reach(to)) });
});

afterEach(() => {
  talk.end();
  box.remove();
  onAway.mockReset();
  jest.useRealTimers();
});

const tall = new WeakMap<Element, number>();
const bottom = () => [...list.children].reduce((sum, row) => sum + tall.get(row)!, 0);

function row(id: string, height: number, kind: 'me' | 'say') {
  const node = document.createElement('li');
  node.className = kind;
  node.dataset['row'] = id;
  // As in the talk: an answer is read from its question.
  if (kind === 'me' || !list.lastElementChild?.matches('.me')) node.dataset['starts'] = '';
  tall.set(node, height);
  size(node, 'offsetHeight', () => tall.get(node)!);
  size(node, 'offsetTop', () => [...list.children].slice(0, [...list.children].indexOf(node)).reduce((sum, before) => sum + tall.get(before)!, 0));
  return list.appendChild(node);
}

/** A thread with 1000 pixels of talk in it. */
function open(thread: string) {
  list.replaceChildren();
  row('a', 500, 'say');
  row('b', 500, 'say');
  talk = followTalk(box, list, { thread, news: false, onAway });
}

function grows(node: Element, to: number) {
  tall.set(node, to);
  resized();
}

function scrolls(to: number) {
  box.scrollTop = to;
  box.dispatchEvent(new Event('scroll'));
}

const act = (type: string, what: object = {}) => box.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), what));

test('what was sent stands near the top, and the answer grows under it', () => {
  open('sent');
  const question = row('q', 60, 'me');
  talk.sent('q');
  expect(question.offsetTop - box.scrollTop).toBe(24);
  const answer = row('answer', 40, 'say');
  for (const height of [40, 200, 900]) {
    grows(answer, height);
    expect(question.offsetTop - box.scrollTop).toBe(24);
  }
});

test('a question that stands in another row after the talk was read again is still in sight', () => {
  open('read');
  row('q', 60, 'me');
  row('part', 40, 'say');
  talk.sent('q');
  // The server has the question and its answer, and less than there was before them.
  list.replaceChildren();
  row('a', 200, 'say');
  const question = row('s:0', 60, 'me');
  row('s:0:a', 150, 'say');
  talk.replaced('s:0');
  resized();
  expect(question.offsetTop - box.scrollTop).toBe(24);
});

test('where only a few lines are in sight, what was said stands right at the top', () => {
  seen = 108;
  open('low');
  const answer = row('answer', 200, 'say');
  answer.dataset['starts'] = '';
  talk.said();
  expect(answer.offsetTop - box.scrollTop).toBe(10);
});

test.each([
  ['the wheel', () => act('wheel', { deltaY: -40 })],
  ['PageUp', () => act('keydown', { key: 'PageUp' })],
  ['a finger', () => (act('touchstart', { touches: [{ clientY: 100 }] }), act('touchmove', { touches: [{ clientY: 130 }] }), act('touchend'))],
])('%s releases the talk, and nothing that comes takes the reader away', (by, back) => {
  open(by);
  expect(box.scrollTop).toBe(600);
  back();
  scrolls(560);
  grows(row('c', 40, 'say'), 700);
  expect(box.scrollTop).toBe(560);
});

test('what grows does not release it by itself, and the wheel downwards does not either', () => {
  open('follows');
  act('wheel', { deltaY: 40 });
  grows(row('c', 40, 'say'), 90);
  expect(box.scrollTop).toBe(690);
});

test('answers that fold away under it make the window taller, and that does not release it', () => {
  seen = 340;
  open('taller');
  expect(box.scrollTop).toBe(660);
  // The browser moves the talk to its new end and says that it was scrolled, before the page hears of the new size.
  seen = 400;
  scrolls(box.scrollTop);
  expect(box.scrollTop).toBe(600);
  resized();
  grows(row('c', 40, 'say'), 90);
  expect(box.scrollTop).toBe(690);
});

test('what the player does brings the newest words, also after going back up', () => {
  open('does');
  act('wheel', { deltaY: -40 });
  scrolls(130);
  row('c', 90, 'say');
  talk.said();
  expect(box.scrollTop).toBe(690);
});

test('at the end it follows again', () => {
  open('again');
  scrolls(200);
  const last = row('c', 100, 'say');
  resized();
  expect(box.scrollTop).toBe(200);
  scrolls(700);
  grows(last, 150);
  expect(box.scrollTop).toBe(750);
});

test('the way back shows after a moment away from the end, and goes at once', () => {
  open('away');
  scrolls(200);
  expect(onAway).not.toHaveBeenCalledWith(true);
  jest.advanceTimersByTime(200);
  expect(onAway).toHaveBeenLastCalledWith(true);
  talk.toEnd();
  expect(box.scrollTop).toBe(600);
  expect(onAway).toHaveBeenLastCalledWith(false);
});

test('each thread keeps the place where the reader was', () => {
  open('one');
  scrolls(130);
  talk.end();
  open('two');
  expect(box.scrollTop).toBe(600);
  talk.end();
  open('one');
  expect(box.scrollTop).toBe(130);
  grows(row('c', 40, 'say'), 300);
  expect(box.scrollTop).toBe(130);
});

test('a talk that went on after a question opens at its newest part, and not at the question again', () => {
  open('went on');
  row('q', 60, 'me');
  row('answer', 300, 'say');
  talk.sent('q');
  const next = row('next', 380, 'say');
  resized();
  expect(next.offsetTop - box.scrollTop).toBe(24);
  // The moves are looked at, and then the talk again.
  talk.end();
  talk = followTalk(box, list, { thread: 'went on', news: false, onAway });
  expect(next.offsetTop - box.scrollTop).toBe(24);
});

describe('a page that is loaded again', () => {
  const KEY = 'chess-coach.places.v1';
  /** Nobody ends the talk of the page before: it goes with its page, and leaves what it had kept by then. */
  function loadedAgain(thread: string, change = (kept: string) => kept) {
    window.dispatchEvent(new Event('pagehide'));
    const kept = change(window.sessionStorage.getItem(KEY) ?? '');
    talk.end();
    window.sessionStorage.setItem(KEY, kept);
    list.style.minHeight = '';
    box.scrollTop = 0;
    jest.resetModules();
    talk = jest.requireActual<{ followTalk: typeof followTalk }>('./following').followTalk(box, list, { thread, news: false, onAway });
  }

  test('has the talk where it was: at the start of a long answer, or where the reader had gone back to', () => {
    open('long');
    const question = row('q', 60, 'me');
    row('answer', 900, 'say');
    talk.sent('q');
    expect(question.offsetTop - box.scrollTop).toBe(24);
    loadedAgain('long');
    expect(question.offsetTop - box.scrollTop).toBe(24);
    scrolls(130);
    loadedAgain('long');
    expect(box.scrollTop).toBe(130);
  });

  test('keeps the room under a question that the app has said something to since', () => {
    open('lesson');
    const question = row('q', 60, 'me');
    row('answer', 40, 'say');
    talk.sent('q');
    row('said', 40, 'say').dataset['starts'] = '';
    talk.said();
    expect(question.offsetTop - box.scrollTop).toBe(24);
    loadedAgain('lesson');
    expect(question.offsetTop - box.scrollTop).toBe(24);
    // It follows still.
    row('long', 700, 'say').dataset['starts'] = '';
    talk.said();
    expect(list.lastElementChild).toHaveProperty('offsetTop', box.scrollTop + 24);
  });

  test('stays there while what stands over it finds its height and the rest is put over it', () => {
    open('comes');
    const question = row('q', 60, 'me');
    const answer = row('answer', 900, 'say');
    talk.sent('q');
    loadedAgain('comes');
    // The browser keeps the talk no further down than it goes, and says that it was moved.
    tall.set(list.children[0]!, 160);
    scrolls(box.scrollTop);
    resized();
    expect(question.offsetTop - box.scrollTop).toBe(24);
    // It takes the words in sight along with what is put over them.
    list.prepend(row('before', 300, 'say'));
    scrolls(box.scrollTop + 300);
    resized();
    expect(question.offsetTop - box.scrollTop).toBe(24);
    grows(answer, 1200);
    expect(question.offsetTop - box.scrollTop).toBe(24);
    // Who has gone on to the end stays at the end.
    scrolls(9999);
    grows(answer, 1500);
    expect(box.scrollTop).toBe(bottom() - seen);
  });

  test('opens at its end when what was kept cannot be read', () => {
    open('odd');
    scrolls(130);
    for (const odd of ['[["odd",{"row":7}]]', '[["odd"', '{"odd":1}', '7']) {
      loadedAgain('odd', () => odd);
      expect(box.scrollTop).toBe(600);
    }
  });
});

test('a thread opens at the move on the board, also when what stands over it turns out to be lower than it was taken for', () => {
  open('opens');
  const now = row('now', 100, 'say');
  row('after', 900, 'say');
  now.scrollIntoView = () => void (box.scrollTop = now.offsetTop - 150);
  talk.bring(now, true);
  expect(now.offsetTop - box.scrollTop).toBe(150);
  // The messages out of sight have a height by guess until the browser comes to them.
  tall.set(list.children[1]!, 120);
  jest.advanceTimersByTime(200);
  expect(now.offsetTop - box.scrollTop).toBe(150);
  // The reader is not held there.
  scrolls(200);
  jest.advanceTimersByTime(200);
  expect(box.scrollTop).toBe(200);
});

test('while a finger has the sheet of a phone the words stay under it, and then they have their end at the foot again', () => {
  seen = 200;
  open('pulled');
  expect(box.scrollTop).toBe(800);
  document.documentElement.dataset['pulls'] = 'sheet';
  seen = 400;
  resized();
  expect(box.scrollTop).toBe(800);
  delete document.documentElement.dataset['pulls'];
  resized();
  expect(box.scrollTop).toBe(600);
  // Nobody has gone back up, so it follows still.
  row('c', 90, 'say');
  resized();
  expect(box.scrollTop).toBe(690);
});

test('a window of another width leaves who follows at the end, though the rows got taller', () => {
  open('width');
  wide = 400;
  grows(list.lastElementChild!, 800);
  expect(box.scrollTop).toBe(900);
});
