// The edge between a sheet and the board, and between two sheets: pulled with the pointer or with the arrow keys, and back
// to its best place with a double press.
import type { SheetName } from '../../geometry';
import { kept, withSheet } from './kept';
import { GRIPS, isFlat, pulled, pushed, sideOf, STEP, untouched } from './moving';
import { atOnce } from './pace';
import { table, thing } from './things';
import { usePulled } from './usePulled';

const NAMES = { talk: "the coach's sheet", score: 'the scoresheet', list: 'the list' } as const satisfies Record<SheetName, string>;

export function Grip({ of: name, size, flat }: { readonly of: SheetName; /** How wide or high the sheet is now. */ readonly size: number; readonly flat: boolean }) {
  const hands = usePulled(() => {
    const plan = table.plan();
    if (!plan) return null;
    const before = kept.get();
    let now = before;
    let [stacked, away] = [plan.stacked, false];
    // The board is only stretched meanwhile (stage.css).
    document.documentElement.dataset.pulls = 'edge';
    return {
      cursor: isFlat(name, plan) ? 'ns-resize' : 'ew-resize',
      to: (by) => {
        const next = pulled(name, by, plan, before, table.draft);
        // Let go too narrow it goes, and until then it comes back with a hand that turns round.
        now = next.gone ? withSheet(next.moved, name, false) : next.moved;
        const over = next.past ? pushed(name, sideOf(name, plan, before), next.past, table.draft(withSheet(before, name, false))) : null;
        const draft = over ?? next.held ?? table.draft(now);
        const goes = next.gone && !over;
        // Where two boards become so small that there is room under them, the scoresheet goes there from over the talk.
        table.lay(draft, draft.stacked === stacked && goes === away ? 'along' : 'travel');
        [stacked, away] = [draft.stacked, goes];
        document.documentElement.dataset.pulls = next.gone ? 'gone' : 'edge';
        return true;
      },
      end: (done) => {
        delete document.documentElement.dataset.pulls;
        table.release(() => done && kept.set(now));
      },
    };
  });
  const onKeyDown = (key: string): boolean => {
    const plan = table.plan();
    if (!plan) return false;
    const by = { ArrowLeft: { x: -STEP, y: 0 }, ArrowRight: { x: STEP, y: 0 }, ArrowUp: { x: 0, y: -STEP }, ArrowDown: { x: 0, y: STEP } }[key];
    if (key !== 'Enter' && (!by || (by.y !== 0) !== isFlat(name, plan))) return false;
    atOnce();
    kept.set(by ? pulled(name, by, plan, kept.get(), table.draft).moved : untouched(name, plan, kept.get()));
    return true;
  };
  return (
    <div
      ref={thing(GRIPS[name])}
      className={`grip${flat ? ' flat' : ''}`}
      role="separator"
      tabIndex={0}
      aria-orientation={flat ? 'horizontal' : 'vertical'}
      aria-label={flat ? 'How high the scoresheet is' : `How wide ${NAMES[name]} is`}
      aria-valuenow={Math.round(size)}
      // Without them it is read as a part of a hundred.
      aria-valuemin={0}
      aria-valuemax={flat ? window.innerHeight : window.innerWidth}
      data-tip="Pull, or press twice for the best size"
      // On the side of the board, because the coach's words and the scoresheet are what is read.
      data-tip-side={name === 'list' || flat ? undefined : sideOf(name, { stacked: false }, kept.get()) === 'l' ? 'right' : 'left'}
      onDoubleClick={() => {
        const plan = table.plan();
        if (plan) kept.set(untouched(name, plan, kept.get()));
      }}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || !onKeyDown(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      {...hands}
    />
  );
}
