/** The page as it was left lies over the app until the app shows the same, or shows that something else is there now. */
import '../../../../dev/fake-page';

import { keepFirstScreen } from './keep';
import { writePicture } from './picture';

const LEFT = '<div class="leaf"><h1>Games</h1><ol><li>One</li><li>Two</li></ol></div>';
const COMING = '<div class="leaf"><h1>Games</h1><i class="skeleton"></i></div>';

let app: HTMLElement;
let given = 0;
let end = () => undefined as void;
/** What has changed is told of when the script is done, and a moment later it is looked at. */
const pass = async (ms: number) => {
  await Promise.resolve();
  jest.advanceTimersByTime(ms);
};

beforeEach(() => {
  jest.useFakeTimers();
  given = 0;
  delete window.firstScreen;
  app = document.createElement('div');
  app.className = 'app';
  document.body.replaceChildren(app);
});
afterEach(() => {
  end();
  jest.useRealTimers();
});

/** The app has just drawn itself, and over it lies what was left. That hears of the app when the script is done, and no sooner. */
function begin(inside: string) {
  app.innerHTML = LEFT;
  const drawn = writePicture(app)!;
  void Promise.resolve().then(() => (window.firstScreen = { drawn, give: () => (given += 1) }));
  app.innerHTML = inside;
  end = keepFirstScreen();
}

test('it goes in the same moment when the app begins with just that', async () => {
  begin(LEFT);
  await pass(0);
  expect(given).toBe(1);
});

test('it stays while an answer is on its way, however long nothing happens, and goes as soon as the app has got as far', async () => {
  begin(COMING);
  await pass(2000);
  expect(given).toBe(0);
  app.querySelector('.leaf')!.innerHTML = '<h1>Games</h1><ol><li>One</li></ol>';
  await pass(100);
  expect(given).toBe(0);
  app.querySelector('ol')!.insertAdjacentHTML('beforeend', '<li>Two</li>');
  await pass(50);
  expect(given).toBe(1);
  await pass(5000);
  expect(given).toBe(1);
});

test('when something is otherwise than it was, that is seen a moment after it has come, also while a number goes on counting', async () => {
  begin('<div class="leaf"><h1>Games</h1><ol><li>One</li><li>Three</li></ol></div><b>1</b>');
  for (let at = 2; at < 7; at += 1) {
    app.querySelector('b')!.firstChild!.nodeValue = String(at);
    await pass(50);
  }
  expect(given).toBe(0);
  await pass(60);
  expect(given).toBe(1);
});

test('the app that is gone again looks at nothing any more', async () => {
  begin(COMING);
  end();
  app.innerHTML = LEFT;
  await pass(1000);
  expect(given).toBe(0);
});
