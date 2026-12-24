/** What every page of the library is made of, in a document: a name that stays, a list that points, and the words under the board. */
import { draw, type Drawn } from '../../../../dev/fake-page';

import { act, useLayoutEffect } from 'react';

import { visit } from '../drive/actions';
import { freeBoard } from '../store/model';
import { workspace } from '../store/workspace';
import { Back } from './Back';
import { BandPlace, Entries, Opening, Page, UnderBoard, UnderPlace, WithContents } from './Page';
import { useSight } from './sight';

let mockBack = false;
jest.mock('../shell/history', () => ({ ...jest.requireActual<object>('../shell/history'), wentBack: () => mockBack }));

let drawn: Drawn;
beforeEach(() => {
  jest.useFakeTimers();
  mockBack = false;
});
afterEach(() => {
  drawn.end();
  jest.useRealTimers();
});

test('a page of the menu keeps its name as the title, whatever is true today', () => {
  drawn = draw(<Page name="Puzzles" />);
  const title = drawn.box.querySelector('h1');
  expect(title?.textContent).toBe('Puzzles');
  drawn.again(<Page name="Puzzles" lead="Two are waiting." />);
  expect(drawn.box.querySelector('h1')).toBe(title);
  expect(drawn.box.querySelector('.today')?.textContent).toBe('Two are waiting.');
  drawn.again(<Page lead="Forks" />);
  expect(drawn.box.querySelector('h1')?.textContent).toBe('Forks');
  expect(drawn.box.querySelector('.today')).toBeNull();
});

describe('a page that opens', () => {
  /** How many parts the page had as each of them came. */
  let came: number[];
  function Part({ name }: { readonly name: string }) {
    useLayoutEffect(() => void came.push(document.querySelectorAll('section').length), []);
    return <section>{name}</section>;
  }
  /** Shows a board of its own beside it, as every page does. */
  function Lessons() {
    useSight('lessons', { id: 'fork', boards: () => [freeBoard('the fork')] });
    return <Page name="Lessons" about="All of them."><Part name="Next" /><Part name="Openings" /></Page>;
  }
  const onShow = () => workspace.get().look?.boards.map(({ id }) => id) ?? null;
  const nextFrame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
  beforeEach(() => {
    jest.useRealTimers();
    came = [];
    visit('lessons');
  });
  afterEach(() => workspace.keepNow());

  test('has its head first, and then its board and its parts, one after another', async () => {
    drawn = draw(<Opening><Lessons /></Opening>);
    expect(drawn.box.textContent).toBe('LessonsAll of them.');
    expect(onShow()).toBeNull();
    // It says that more is on its way.
    expect(drawn.box.querySelector('.skeleton')).not.toBeNull();
    await nextFrame();
    expect(drawn.box.textContent).toBe('LessonsAll of them.NextOpenings');
    expect(came).toEqual([1, 2]);
    expect(onShow()).toEqual(['the fork']);
    expect(drawn.box.querySelector('.skeleton')).toBeNull();
  });

  test('is there at once for who comes back to it, so that it can be scrolled to where it was', () => {
    mockBack = true;
    drawn = draw(<Opening><Lessons /></Opening>);
    expect(drawn.box.textContent).toBe('LessonsAll of them.NextOpenings');
    expect(came).toEqual([2, 2]);
  });
});

test('what is pointed at with the keyboard is told once the focus has rested on it', () => {
  const pointed: string[] = [];
  drawn = draw(<Entries label="Notes" entries={['pins', 'forks', 'skewers'].map((id) => ({ id, title: id, onClick: () => undefined }))} onPoint={(id) => pointed.push(id)} />);
  const buttons = [...drawn.box.querySelectorAll('button')];
  act(() => buttons[0]!.focus());
  act(() => void jest.advanceTimersByTime(20));
  act(() => buttons[2]!.focus());
  act(() => void jest.advanceTimersByTime(100));
  expect(pointed).toEqual(['skewers']);
  expect(buttons.map(({ tabIndex }) => tabIndex)).toEqual([-1, -1, 0]);
});

test('the words about the board stand under it and not in the page, and go with the page', () => {
  const place = document.body.appendChild(document.createElement('div'));
  const page = (title: string) => (
    <UnderPlace value={place}>
      <Page name="Lessons"><UnderBoard title={title}>See it coming.</UnderBoard></Page>
    </UnderPlace>
  );
  drawn = draw(page('Forks'));
  expect(place.textContent).toBe('ForksSee it coming.');
  expect(drawn.box.textContent).toBe('Lessons');
  drawn.again(page('Pins'));
  expect(place.querySelector('h2')?.textContent).toBe('Pins');
  drawn.again(null);
  expect(place.textContent).toBe('');
  place.remove();
});

test('beside the small board of a phone stand the way back and the title, and the rest of the page under it', () => {
  const band = document.body.appendChild(document.createElement('div'));
  const page = (place: HTMLElement | null) => (
    <BandPlace value={place}>
      <Back view="lessons">Lessons</Back>
      <Page lead="Forks" about="One piece, two targets.">words</Page>
    </BandPlace>
  );
  drawn = draw(page(band));
  expect(band.textContent).toBe('LessonsForks');
  expect(drawn.box.textContent).toBe('One piece, two targets.words');
  drawn.again(page(null));
  expect(band.textContent).toBe('');
  expect(drawn.box.textContent).toBe('LessonsForksOne piece, two targets.words');
  band.remove();
});

test('the contents say which of them is open', () => {
  drawn = draw(<WithContents label="Topics" chapters={[{ id: 'a', title: 'Rules', count: 19, onClick: () => undefined }, { id: 'b', title: 'Tactics', count: 29, current: true, onClick: () => undefined }]}>words</WithContents>);
  expect([...drawn.box.querySelectorAll('nav button')].map((one) => [one.textContent, one.getAttribute('aria-current')])).toEqual([['Rules19', null], ['Tactics29', 'page']]);
});
