import { doing, draw, type Drawn } from '../../../../../dev/fake-page';

import { planOf, UNMOVED, type Frame, type Lying, type Rect } from '../../geometry';
import { table, thing, useTable } from './things';

const TABLE: Frame = { width: 1440, height: 900 };
const PHONE: Frame = { width: 390, height: 844 };
let page: Drawn;
afterEach(() => page.end());

/** The boards as the page draws them (shell/Workspace.tsx): each as large as the plan has it. */
function Page({ frame, lying }: { readonly frame: Frame; readonly lying: Lying }) {
  const plan = planOf(frame, lying);
  useTable(plan, lying, UNMOVED);
  return (
    <>
      <main ref={thing('board')} data-size={plan.size} />
      {lying.two ? <section ref={thing('beside')} data-size={plan.size} /> : null}
    </>
  );
}

/** Where a board is seen, and how large: as it was drawn, by what its transform makes of that. */
function seen(what: string): Pick<Rect, 'x' | 'y' | 'w'> {
  const board = page.box.querySelector<HTMLElement>(what)!;
  const [x, y, scale] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(board.style.transform)!.slice(1).map(Number) as [number, number, number];
  return { x, y, w: Math.round(scale * Number(board.dataset.size) * 100) / 100 };
}
const placeOf = ({ x, y, w }: Rect) => ({ x, y, w });

const SPOT: Rect = { x: 40, y: 84, w: 360, h: 378 };
const NEXT: Rect = { x: 424, y: 84, w: 360, h: 378 };

test.each([
  ['the table', TABLE, {}],
  ['a page of the library', TABLE, { page: 'board' }],
  ['two boards', TABLE, { two: 'l' }],
  ['a page of a phone', PHONE, { page: 'board' }],
  ['the sheet of a phone that is up', PHONE, { up: true }],
] as const)('one step back from %s a board has its place among all of them, and the table has it again as it was', (_, frame, lying) => {
  page = draw(<Page frame={frame} lying={lying} />);
  const two = 'two' in lying ? lying.two : null;
  const after: Lying = { two };
  // The page and the sheet are left in the same moment.
  page.again(<Page frame={frame} lying={{ ...after, back: { board: SPOT, beside: two && NEXT } }} />);
  expect(seen('main')).toEqual(placeOf(SPOT));
  if (two) expect(seen('section')).toEqual(placeOf(NEXT));
  // Something else is drawn anew meanwhile, and the board stays.
  page.again(<Page frame={frame} lying={{ ...after, names: true, back: { board: SPOT, beside: two && NEXT } }} />);
  expect(seen('main')).toEqual(placeOf(SPOT));
  page.again(<Page frame={frame} lying={after} />);
  expect(seen('main')).toEqual(placeOf(planOf(frame, after).things.board!));
});

test('a board that is first drawn one step back is as large as its place there', () => {
  page = draw(<Page frame={TABLE} lying={{ back: { board: SPOT, beside: null } }} />);
  page.again(<Page frame={TABLE} lying={{ two: 'l', back: { board: SPOT, beside: NEXT } }} />);
  expect(seen('section')).toEqual(placeOf(NEXT));
});

test('in a draft of a hand a board is only seen larger or smaller, and is drawn for its size when that is let go', () => {
  page = draw(<Page frame={TABLE} lying={{}} />);
  const draft = table.draft({ ...UNMOVED, talk: { ...UNMOVED.talk, w: 600 } });
  expect(draft.size).toBeLessThan(planOf(TABLE).size);
  table.take();
  doing(() => table.lay(draft, 'along'));
  expect(seen('main')).toEqual(placeOf(draft.things.board!));
  doing(() => table.release(() => undefined));
  expect(seen('main')).toEqual(placeOf(planOf(TABLE).things.board!));
});
