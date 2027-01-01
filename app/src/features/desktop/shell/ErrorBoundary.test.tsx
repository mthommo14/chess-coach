/** The page as a browser begins it, when the app stops: words, and two ways on. */
import '../../../../dev/fake-page';

import { act, type ReactNode } from 'react';

const mockBroke = () => Object.assign(new TypeError('made up'), { stack: 'TypeError: made up\n    at f (https://chess.example/_expo/static/js/web/index-0a1b2c.js:3:4567)' });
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
const press = (label: string) => act(async () => [...root.querySelectorAll('button')].find(({ textContent }) => textContent === label)!.click());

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
  await act(async () => void (await new Promise((done) => setTimeout(done)))); // the server answers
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
