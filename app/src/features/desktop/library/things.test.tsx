/** The things of a page and the board beside it, when what they show takes a while to come. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import { act } from 'react';

import { visit } from '../drive/actions';
import { freeBoard, type Board } from '../store/model';
import { workspace } from '../store/workspace';
import { UnderPlace } from './Page';
import { useThings, type Thing } from './things';

/** What was opened. */
let opened: string[];
/** Brings the board of a game. */
let come: Record<string, () => void>;
/** The newest game of a row, whose board takes a while. */
function newest(row: string, game: string): Thing {
  const board = new Promise<readonly Board[]>((done) => (come[game] = () => done([freeBoard(game)])));
  return { id: row, sight: { id: row, of: game, boards: () => board }, under: { title: `In ${game}`, about: null }, act: { label: 'Go through it', run: () => opened.push(game) } };
}

function Rows({ things, next }: { readonly things: readonly Thing[]; readonly next: Thing | null }) {
  const { choices, see, under } = useThings('progress', things, next);
  return <>{under}{choices(things).map((one) => <i key={one.id} className={one.current ? 'on' : undefined} onClick={() => see(one.id)}>{one.id}</i>)}</>;
}

let drawn: Drawn;
let under: HTMLElement;
beforeEach(() => {
  [opened, come] = [[], {}];
  under = document.body.appendChild(document.createElement('div'));
  doing(() => visit('progress'));
});
afterEach(() => {
  drawn.end();
  under.remove();
  workspace.keepNow();
});

const page = (things: readonly Thing[], next: Thing | null = things[0] ?? null) => <UnderPlace value={under}><Rows things={things} next={next} /></UnderPlace>;
const onBoard = () => workspace.get().look?.boards.map(({ id }) => id) ?? null;
const said = () => under.querySelector('h2')?.textContent;
const press = () => doing(() => under.querySelector('button')!.click());
const brought = (game: string) => act(async () => come[game]!());

test('until the board of the new one is here, the words and the button stay with the one that lies there', async () => {
  drawn = draw(page([newest('opening', 'g1')]));
  await brought('g1');
  drawn.again(page([newest('opening', 'g2')]));
  expect([onBoard(), said()]).toEqual([['g1'], 'In g1']);
  press();
  await brought('g2');
  expect([onBoard(), said()]).toEqual([['g2'], 'In g2']);
  press();
  expect(opened).toEqual(['g1', 'g2']);
});

test('a board that was overtaken by a newer one of the same row does not come up', async () => {
  drawn = draw(page([newest('opening', 'g1')]));
  await brought('g1');
  drawn.again(page([newest('opening', 'g2')]));
  drawn.again(page([newest('opening', 'g3')]));
  await brought('g3');
  await brought('g2');
  expect([onBoard(), said()]).toEqual([['g3'], 'In g3']);
});

test('nobody is taken back from what they pointed at since', async () => {
  const [opening, ending] = [newest('opening', 'g1'), newest('ending', 'e1')];
  drawn = draw(page([opening, ending]));
  await brought('g1');
  doing(() => drawn.box.querySelectorAll<HTMLElement>('i')[1]!.click());
  drawn.again(page([newest('opening', 'g2'), ending], opening));
  await brought('e1');
  await act(async () => come.g2!());
  expect([onBoard(), said()]).toEqual([['e1'], 'In e1']);
  expect(drawn.box.querySelector('.on')?.textContent).toBe('ending');
});

test('a page that has nothing to show any more says nothing about the board that went', async () => {
  drawn = draw(page([newest('opening', 'g1')]));
  await brought('g1');
  drawn.again(page([]));
  expect(onBoard()).toBeNull();
  expect(under.textContent).toBe('');
});
