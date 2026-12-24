/** Where the keyboard goes when a page of the library opens. */
import { doing, draw, press, type Drawn } from '../../../../dev/fake-page';

import { Library } from './Library';

let mockLoads = false;
const mockPage = () => (
  <>
    <h1>The page</h1>
    {mockLoads ? <div className="skeleton" /> : null}
  </>
);
jest.mock('./AiGames', () => ({ AiGames: () => null }));
jest.mock('./Encyclopedia', () => ({ Encyclopedia: () => null }));
jest.mock('./Games', () => ({ Games: () => mockPage() }));
jest.mock('./Lessons', () => ({ Lessons: () => null }));
jest.mock('./Play', () => ({ Play: () => null }));
jest.mock('./Progress', () => ({ Progress: () => null }));
jest.mock('./Puzzles', () => ({ Puzzles: () => null }));
jest.mock('./You', () => ({ You: () => null }));

function App({ open }: { readonly open: boolean }) {
  return (
    <>
      <nav className="side"><button type="button">Games</button></nav>
      <textarea />
      {open ? <section className="leaf"><div className="scroll" tabIndex={-1}><Library view="games" /></div></section> : null}
    </>
  );
}

let drawn: Drawn;
beforeEach(() => {
  mockLoads = false;
  drawn = draw(<App open={false} />);
});
afterEach(async () => {
  drawn.end();
  // A page that closes looks one frame later where the keyboard went.
  await new Promise(requestAnimationFrame);
});

const from = (place?: string) => doing(() => (place ? drawn.box.querySelector<HTMLElement>(place)?.focus() : (document.activeElement as HTMLElement).blur()));
const opened = (how: () => void) => {
  how();
  drawn.again(<App open />);
  return document.activeElement!;
};
const byKey = () => void press('g');
const byMouse = () => doing(() => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));

test('a page that a key opened has the focus on its title, from nowhere and from a text', () => {
  from();
  expect(opened(byKey).textContent).toBe('The page');
  drawn.again(<App open={false} />);
  from('textarea');
  expect(opened(byKey).tagName).toBe('H1');
});

test('one that is still loading has it on what scrolls, and on its title once it is here', async () => {
  mockLoads = true;
  from();
  expect(opened(byKey).className).toBe('scroll');
  drawn.box.querySelector('.skeleton')!.remove();
  await Promise.resolve();
  expect(document.activeElement!.tagName).toBe('H1');
});

test('it stays in the list, and where it was for somebody with a mouse', () => {
  from('.side button');
  expect(opened(byKey).textContent).toBe('Games');
  drawn.again(<App open={false} />);
  from('textarea');
  expect(opened(byMouse).tagName).toBe('TEXTAREA');
});
