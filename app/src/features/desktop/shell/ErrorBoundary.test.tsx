/** The page as a browser begins it, when the app stops: words, and two ways on. */
import '../../../../dev/fake-page';

import { act, type ReactNode } from 'react';

/** Which part of the page cannot be drawn. */
const mockBroken: { part: 'gate' | 'app' | null } = { part: null };
const mockDrawn = (part: 'gate' | 'app', children: ReactNode) => {
  if (mockBroken.part === part) throw new Error('made up');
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

  const fresh = jest.spyOn(store.workspace, 'startFresh').mockReturnValue(undefined);
  await press('Start fresh');
  expect(fresh).toHaveBeenCalledTimes(1);
  await press('Load it again');
  expect(root.querySelector('h1')).not.toBeNull();
  mockBroken.part = null;
  await press('Load it again');
  expect(root.textContent).toBe('The app');
});
