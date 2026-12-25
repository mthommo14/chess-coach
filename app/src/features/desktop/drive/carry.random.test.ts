/**
 * Anything at all on one to three devices with up to two windows each, over a network that is slow, loses answers and goes
 * away: at the end every device has the same threads, and everything that was made is there. The numbers begin from a seed,
 * so what fails once fails again. SEEDS=500 looks further, and SEED=127 at that one alone.
 */
import { FakeBrowser, type FakeWindow } from '../../../../dev/fake-browser';
import { FakeThreads } from '../../../../dev/fake-threads';

import type * as ClientModule from '@/api/client';

import type * as CarryRules from '../store/carry';
import type * as HandsModule from '../store/hands';
import { START_FEN } from '../store/model';
import type * as MovesModule from '../store/moves';
import type * as ThreadsModule from '../store/threads';
import type * as WorkspaceModule from '../store/workspace';
import type * as CarryModule from './carry';

let mockServer: FakeThreads;
jest.mock('@/api/client', () => {
  const actual = jest.requireActual<typeof ClientModule>('@/api/client');
  return { ...actual, api: mockServer.api(actual.ApiError) };
});

const load = () => ({
  ...jest.requireActual<typeof WorkspaceModule>('../store/workspace'),
  ...jest.requireActual<typeof CarryModule>('./carry'),
  sentOf: jest.requireActual<typeof CarryRules>('../store/carry').sentOf,
  threads: jest.requireActual<typeof ThreadsModule>('../store/threads'),
  move: jest.requireActual<typeof MovesModule>('../store/moves').move,
  hands: jest.requireActual<typeof HandsModule>('../store/hands'),
});
type Page = FakeWindow<ReturnType<typeof load>>;
interface Device {
  readonly browser: FakeBrowser;
  pages: Page[];
}

const seeds = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: Number(process.env.SEEDS ?? 12) }, (_, at) => at + 1);
const STEPS = 40;
const DOES = ['board', 'board', 'hang', 'say', 'name', 'name', 'name', 'thread', 'delete', 'undo', 'go', 'close', 'open', 'hide', 'come', 'net', 'wait', 'wait', 'rest'] as const;

/** Numbers from 0 to 1 that are the same for the same seed (mulberry32). */
function numbers(seed: number): () => number {
  let state = Math.imul(seed, 2654435761);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const comes = (page: Page) => void page.run(({ comeIn }) => comeIn());

async function opens(device: Device) {
  const page = device.browser.open(load);
  page.run(({ carryOn, comeIn, hands }) => {
    carryOn();
    void comeIn();
    hands.onReturn(() => void comeIn());
  });
  device.pages.push(page);
  await wait(1);
}

/** What a device has at the end, to compare: every thread that the server knows, as it would be sent. */
const stateOf = (page: Page) =>
  page.run(({ workspace, sentOf }) =>
    Object.fromEntries(workspace.get().threads.flatMap((thread) => {
      const { boards, name, items, session } = sentOf(thread);
      return thread.carried ? [[thread.id, { name, session, boards: boards.map((board) => [board.id, board.name, board.line.moves.length]), items: items.map((item) => item.id) }]] : [];
    })),
  );

beforeEach(() => jest.useFakeTimers({ now: Date.parse('2026-12-24T00:00:00Z') }));
afterEach(() => jest.useRealTimers());

test.each(seeds)('nothing is lost and all end the same, from seed %i', async (seed) => {
  const random = numbers(seed);
  const upTo = (most: number) => Math.floor(random() * most);
  const oneOf = <T>(all: readonly T[]): T => all[upTo(all.length)]!;
  mockServer = new FakeThreads();
  const [slow, loses] = [oneOf([20, 500, 3000]), oneOf([0, 0, 0.15, 0.3])];
  mockServer.way = () => ({ there: upTo(slow), back: upTo(slow), lost: random() < loses ? 'question' : random() < loses ? 'answer' : null });
  const windows = 1 + upTo(2);
  const devices: Device[] = Array.from({ length: 1 + upTo(3) }, () => ({ browser: new FakeBrowser(), pages: [] }));

  /** The thread that each board and each remark was made in, and the threads that somebody deleted. */
  const made: { readonly kind: 'board' | 'remark'; readonly id: string; readonly home: string }[] = [];
  const deleted = new Set<string>();

  const does = (page: Page, what: (typeof DOES)[number], tag: string) =>
    page.run(({ workspace, threads, move }) => {
      const active = workspace.active();
      const fresh = { thread: `t_${tag}`, board: `b_${tag}t` };
      if (what === 'board' || what === 'thread') {
        if (what === 'thread') workspace.update((space) => threads.newThread(space, fresh, Date.now()));
        const on = workspace.onShow();
        const board = { ...on, id: `b_${tag}`, name: tag, opponent: null, line: { ...on.line, moves: [], cursor: 0, start: START_FEN } };
        workspace.update((space) => threads.addBoard(space, space.active, move(board, 'e2e4', Date.now())));
        made.push({ kind: 'board', id: board.id, home: workspace.active().id });
      } else if (what === 'say') {
        const remark = { kind: 'notice', id: `r_${tag}`, text: tag, createdAt: new Date().toISOString(), local: 0 } as const;
        workspace.changeThread((thread) => ({ ...thread, asked: thread.asked ?? 'Why?', chat: { ...thread.chat, items: [...thread.chat.items, remark] } }));
        made.push({ kind: 'remark', id: remark.id, home: active.id });
      } else if (what === 'name') workspace.change((board) => ({ ...board, name: tag }), oneOf(active.boards).id);
      else if (what === 'hang') workspace.update((space) => threads.moveBoard(space, oneOf(active.boards).id, upTo(active.boards.length)));
      else if (what === 'delete' && random() < 0.4) {
        deleted.add(active.id);
        workspace.update((space) => threads.closeThread(space, active.id, fresh, Date.now()));
      } else if (what === 'undo') {
        const back = workspace.get().closed[0];
        if (back) workspace.update((space) => threads.reopenThread(space, back.id));
      } else if (what === 'go') workspace.update((space) => threads.openThread(space, oneOf(space.threads).id));
    });

  try {
    for (const device of devices) await opens(device);
    for (let step = 0; step < STEPS; step += 1) {
      const device = oneOf(devices);
      if (device.pages.length === 0) await opens(device);
      const page = oneOf(device.pages);
      page.show('visible');
      const what = oneOf(DOES);
      if (what === 'close') {
        page.show('hidden');
        page.close();
        device.pages = device.pages.filter((one) => one !== page);
      } else if (what === 'open') {
        if (device.pages.length < windows) await opens(device);
      } else if (what === 'hide') page.show('hidden');
      else if (what === 'come') comes(page);
      else if (what === 'net') mockServer.away = !mockServer.away && random() < 0.5;
      else if (what === 'wait') await wait(upTo(2500));
      else if (what === 'rest') await wait(upTo(20_000));
      else {
        for (const press of ['pointerdown', 'pointerup']) page.tell(press);
        does(page, what, String(step));
      }
      await wait(upTo(700));
    }

    // Somebody looks at each window again, one after the other, with a network that works.
    mockServer.away = false;
    mockServer.way = () => ({ there: 10, back: 10 });
    for (const device of devices) if (device.pages.length === 0) await opens(device);
    const pages = devices.flatMap((device) => device.pages);
    for (let round = 0; round < 4; round += 1) {
      for (const page of pages) {
        page.show('visible');
        comes(page);
        await wait(70_000);
      }
    }
    const asked = mockServer.asked.length;
    await wait(300_000);
    expect(mockServer.asked.slice(asked)).toEqual([]);

    const first = stateOf(pages[0]!);
    for (const page of pages) expect(stateOf(page)).toEqual(first);
    const lost = made.filter(({ kind, id, home }) => {
      const thread = pages[0]!.run(({ workspace }) => workspace.thread(home));
      const all: readonly { readonly id: string }[] = (kind === 'board' ? thread?.boards : thread?.chat.items) ?? [];
      return !deleted.has(home) && !all.some((one) => one.id === id);
    });
    expect(lost).toEqual([]);
  } finally {
    for (const { browser } of devices.toReversed()) browser.end();
  }
}, 60_000);
