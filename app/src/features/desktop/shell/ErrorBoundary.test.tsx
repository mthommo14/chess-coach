/** The page as a browser begins it, when the app stops: words, and two ways on. */
import { draw } from '../../../../dev/fake-page';

import { act, type ReactNode } from 'react';

import { ErrorBoundary } from './ErrorBoundary';

const mockBroke = (at = '3:4567') => Object.assign(new TypeError('made up'), { stack: `TypeError: made up\n    at f (https://chess.example/_expo/static/js/web/index-0a1b2c.js:${at})` });
/** What the server was told. */
const told: unknown[] = [];
beforeEach(() => {
  told.length = 0;
  globalThis.fetch = jest.fn(async (path: string, { body }: { readonly body: string }) => {
    if (!path.endsWith('/api/errors')) throw new TypeError('not in this test');
    told.push(JSON.parse(body));
    return { json: async () => ({ code: '7KQ2MX' }) };
  }) as unknown as typeof fetch;
});

/** Which part of the page cannot be drawn. */
const mockBroken: { part: 'gate' | 'app' | null } = { part: null };
const mockDrawn = (part: 'gate' | 'app', children: ReactNode) => {
  if (mockBroken.part === part) throw mockBroke();
  return children;
};
jest.mock('../styles', () => ({}));
jest.mock('./Workspace', () => ({ Workspace: () => mockDrawn('app', 'The app') }));
jest.mock('@/features/signin/SignInGate', () => ({ SignInGate: ({ children }: { readonly children: ReactNode }) => mockDrawn('gate', children) }));

const root = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }));
const press = (label: string, within: HTMLElement = root) => act(async () => [...within.querySelectorAll('button')].find(({ textContent }) => textContent === label)!.click());
const answered = () => act(async () => void (await new Promise((done) => setTimeout(done))));

test.each(['gate', 'app'] as const)('wherever it breaks, such as in the %s, it can be loaded again or begun afresh, and no picture lies over that', async (part) => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined); // React says what broke
  const give = jest.fn();
  window.firstScreen = { drawn: '', give };
  mockBroken.part = part;
  let store!: typeof import('../store/workspace');
  await act(async () =>
    jest.isolateModules(() => {
      jest.requireActual('../../../../index.web');
      store = jest.requireActual('../store/workspace');
    }),
  );
  expect(root.querySelector('.cc > [role="alert"] > h1')?.textContent).toBe('ChessBrain stopped working.');
  expect(give).toHaveBeenCalledTimes(1);
  await answered();
  expect(root.querySelector('.report')?.textContent).toBe('If you report this, send the code 7KQ2MX.');
  expect(told).toEqual([{ kind: 'TypeError', page: '', build: null, at: ['index-0a1b2c.js:3:4567'] }]);

  const fresh = jest.spyOn(store.workspace, 'startFresh').mockReturnValue(undefined);
  await press('Start fresh');
  expect(fresh).toHaveBeenCalledTimes(1);
  await press('Load it again');
  expect(root.querySelector('h1')).not.toBeNull();
  expect([told.length, root.querySelector('.report')?.textContent?.includes('7KQ2MX')]).toEqual([1, true]); // the same one again
  mockBroken.part = null;
  await press('Load it again');
  expect(root.textContent).toBe('The app');
});

describe('when something else breaks after "Load it again"', () => {
  /** A part that breaks at the first place, and after that at the second. The server answers when the test says so. */
  async function breaksTwice(line: number, between: (answer: (code: string) => Promise<void>) => Promise<void>) {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const waiting: ((code: string) => void)[] = [];
    globalThis.fetch = jest.fn(() => new Promise((done) => waiting.push((code) => done({ json: async () => ({ code }) })))) as unknown as typeof fetch;
    const answer = (to: number) => (code: string) => {
      waiting[to]!(code);
      return answered();
    };
    const broken = { at: `${line}:1` };
    const Part = (): ReactNode => {
      throw mockBroke(broken.at);
    };
    const { box, end } = draw(<ErrorBoundary><Part /></ErrorBoundary>);
    await between(answer(0));
    broken.at = `${line}:2`;
    await press('Load it again', box);
    return { says: () => box.querySelector('.report')!.textContent, first: answer(0), second: answer(1), end };
  }

  test('the code of the first is gone until that of the second is there', async () => {
    const { says, second, end } = await breaksTwice(5, (first) => first('AAAAAA'));
    expect(says()).toBe('');
    await second('BBBBBB');
    expect(says()).toBe('If you report this, send the code BBBBBB.');
    end();
  });

  test('a late answer about the first changes nothing', async () => {
    const { says, first, second, end } = await breaksTwice(6, async () => undefined);
    await second('BBBBBB');
    await first('AAAAAA');
    expect(says()).toBe('If you report this, send the code BBBBBB.');
    end();
  });
});
