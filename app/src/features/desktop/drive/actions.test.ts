/** Deleting and naming a thread, while the coach answers or the server is away. */
import { FakeBrowser, type FakeWindow } from '../../../../dev/fake-browser';

import type * as ClientModule from '@/api/client';
import type { ChatEvent, ChatSummary, ChatTurn } from '@/api/types';

import type * as ToastModule from '../toast';
import type * as TurnsModule from '../coach/turns';
import type * as WorkspaceModule from '../store/workspace';
import type * as ActionsModule from './actions';

type Tell = (event: ChatEvent) => void;
const mockStream = jest.fn();
const mockApi = {
  chat: jest.fn(),
  chats: jest.fn(),
  changeChat: jest.fn(),
  interrupt: jest.fn(),
  jobs: jest.fn(),
  deleteChat: jest.fn(),
  restoreChat: jest.fn(),
};
jest.mock('@/api/client', () => ({ ...jest.requireActual<object>('@/api/client'), streamChat: (...args: unknown[]) => mockStream(...args) as unknown, api: mockApi }));
jest.mock('../engine/engine', () => ({ engine: { play: jest.fn(), look: jest.fn(), rest: jest.fn() }, useEngine: jest.fn() }));

const load = () => ({
  ...jest.requireActual<typeof WorkspaceModule>('../store/workspace'),
  ...jest.requireActual<typeof TurnsModule>('../coach/turns'),
  ...jest.requireActual<typeof ActionsModule>('./actions'),
  ApiError: jest.requireMock<typeof ClientModule>('@/api/client').ApiError,
  toast: jest.requireActual<typeof ToastModule>('../toast').toastNow,
});
type Page = FakeWindow<ReturnType<typeof load>>;

const NOW = '2026-12-24T00:00:00Z';
const text = (words: string): ChatEvent => ({ event: 'text_delta', data: { text: words } });
const DONE: ChatEvent = { event: 'done', data: {} };
const turn = (set: Partial<ChatTurn> = {}): ChatTurn => ({ id: 1, message: 'Why?', board: null, status: 'done', events: [text('Take the knight.')], created_at: NOW, heard: null, ...set });
const known = (set: Partial<ChatSummary> = {}): ChatSummary => ({ session_id: 's1', name: null, color: null, message: 'Why?', about: null, board: null, turns: 1, status: 'done', started_at: NOW, used_at: NOW, ...set });

let browser: FakeBrowser;
let page: Page;
beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse(NOW) });
  jest.resetAllMocks();
  for (const one of [mockApi.changeChat, mockApi.interrupt, mockApi.deleteChat, mockApi.restoreChat]) one.mockResolvedValue({});
  mockApi.jobs.mockResolvedValue([]);
  mockApi.chats.mockResolvedValue({ chats: [] });
  mockStream.mockImplementation(async (_: unknown, tell: Tell) => {
    tell({ event: 'session', data: { session_id: 's1', turn: 1 } });
    [text('Take the knight.'), DONE].forEach(tell);
    return { completed: true };
  });
  browser = new FakeBrowser();
  page = browser.open(load);
});
afterEach(() => {
  browser.end();
  jest.useRealTimers();
});

const wait = (ms = 100) => jest.advanceTimersByTimeAsync(ms);
const thread = (on = page) => on.run(({ workspace }) => workspace.active());
const asks = (words = 'Why?') => page.run(({ askIn }) => askIn(thread().id, words));
const toast = () => page.run((app) => app.toast())!;
const words = () => thread().chat.items.map((item) => (item.kind === 'assistant' ? item.parts.map((part) => (part.kind === 'text' ? part.text : part.kind)).join('') : item.text));

describe('a thread that is deleted while the coach answers', () => {
  let id: string;
  let tell!: Tell;
  let end!: (how: { completed: boolean }) => void;
  let signal!: AbortSignal;
  beforeEach(async () => {
    mockStream.mockImplementation((_: unknown, to: Tell, stops: AbortSignal) => {
      [tell, signal] = [to, stops];
      to({ event: 'session', data: { session_id: 's1', turn: 1 } });
      return new Promise((resolve) => (end = resolve));
    });
    asks();
    await wait(2000);
    id = thread().id;
    page.run(({ deleteThread }) => {
      tell(text('Because '));
      deleteThread(id);
    });
  });
  const undo = () => page.run(() => toast().action!.run());

  test('comes back with the answer as far as it got, and can be asked on in', async () => {
    page.run(() => tell(DONE));
    end({ completed: true });
    await wait();
    // It cannot be read before the server has brought it back.
    let back!: () => void;
    mockApi.restoreChat.mockReturnValue(new Promise((resolve) => (back = () => resolve({}))));
    mockApi.chat.mockResolvedValue([turn({ status: 'stopped', events: [text('Because ')] })]);
    undo();
    expect(thread()).toMatchObject({ id, words: 'kept', chat: { turn: { status: 'idle' } } });
    page.run(({ readAll }) => readAll());
    await wait();
    expect(mockApi.chat).not.toHaveBeenCalled();
    back();
    await wait(2000);
    expect(words()).toEqual(['Why?', 'Because ']);
    expect(thread()).toMatchObject({ words: 'here', cut: null, chat: { error: null, items: [{}, { status: 'stopped' }] } });
    expect(asks('And now?')).toBe(true);
  });

  test('does nothing more of the answer until it is read again', async () => {
    const watch: ChatEvent = { event: 'watch', data: { on: true } };
    page.run(() => tell({ event: 'tool_start', data: { id: 't', name: 'watch_solving', label: 'Watching' } }));
    expect(signal.aborted).toBe(true);
    undo();
    expect(thread().watch.asked).toBe(false);
    end({ completed: false });
    mockApi.chat.mockResolvedValue([turn({ status: 'stopped', events: [text('Because '), { event: 'tool_start', data: { id: 't', name: 'watch_solving', label: 'Watching' } }, watch] })]);
    await wait(2000);
    expect(thread().watch.asked).toBe(true);
    expect(thread()).toMatchObject({ words: 'here', chat: { turn: { status: 'idle' } } });
  });
});

describe('a name given while the server is away', () => {
  const away = () => mockApi.changeChat.mockRejectedValue(page.run(({ ApiError }) => new ApiError('unavailable', 'Nobody there.', null)));
  const lists = (set: Partial<ChatSummary>, on = page) => {
    mockApi.chats.mockResolvedValue({ chats: [known(set)] });
    return on.run(({ readKnown }) => readKnown());
  };

  test('stays, and goes to the server when that is back, also after a reload', async () => {
    asks();
    await wait();
    await lists({ name: 'Forks' });
    expect(thread().name).toBe('Forks');
    away();
    page.run(({ renameThread }) => renameThread(thread().id, 'Knight forks'));
    await wait(1000);
    await lists({ name: 'Forks' });
    expect(thread().name).toBe('Knight forks');
    page.close();
    const again = browser.open(load);
    mockApi.changeChat.mockReset().mockResolvedValue({});
    await lists({ name: 'Forks' }, again);
    expect(thread(again).name).toBe('Knight forks');
    expect(mockApi.changeChat).toHaveBeenCalledWith('s1', { name: 'Knight forks', color: thread(again).color });
    await wait();
    // From then on what is given somewhere else counts again.
    await lists({ name: 'On the phone' }, again);
    expect(thread(again).name).toBe('On the phone');
    expect(mockApi.changeChat).toHaveBeenCalledTimes(1);
  });

  test('to a conversation that only the server has goes back to what it was, and says so', async () => {
    await lists({ name: 'Forks' });
    away();
    page.run(({ renameThread }) => renameThread('s1', 'Knight forks'));
    const name = () => page.run(({ workspace }) => workspace.get().known[0]!.name);
    expect(name()).toBe('Knight forks');
    await wait();
    expect(name()).toBe('Forks');
    expect(toast()).toMatchObject({ tone: 'error', text: 'Nobody there.' });
  });
});
