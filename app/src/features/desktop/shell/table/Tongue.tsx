// What looks out from under the edge of the window where a sheet was put away, in its colour. A press brings the sheet back,
// and a hand pulls it in.
import type { SideOf, Thing } from '../../geometry';
import { kept, withSheet } from './kept';
import { hasWidth, pulled, pushed, type Pulled } from './moving';
import { bringBack, SHEET_KEY } from './sheets';
import { table, thing } from './things';
import { usePulled } from './usePulled';

const OF = {
  talk: { thing: 'tongueTalk', label: 'Bring the coach back', ground: 'paper' },
  score: { thing: 'tongueScore', label: 'Bring the scoresheet back', ground: 'copy' },
} as const satisfies Record<string, { readonly thing: Thing; readonly label: string; readonly ground: string }>;

/** Further than this it is pulled, and not pressed. */
const PULLED = 6;

export function Tongue({ of: name, side }: { readonly of: 'talk' | 'score'; readonly side: SideOf }) {
  const { thing: which, label, ground } = OF[name];
  const hands = usePulled(() => {
    const before = kept.get();
    const open = withSheet(before, name, true);
    const plan = table.draft(open);
    const sheet = plan.things[name];
    if (!sheet) return null;
    const edge = side === 'l' ? sheet.x + sheet.w : sheet.x;
    let [now, wanted, out] = [open, false, false];
    return {
      cursor: 'ew-resize',
      to: (_, { x }) => {
        // From here it is as when its edge is pulled (Grip.tsx). Under the other sheet or under two boards its place is as
        // wide as those, and it is there at once.
        const next: Pulled = hasWidth(name, plan) ? pulled(name, { x: x - edge, y: 0 }, plan, open, table.draft) : { moved: open, gone: false };
        const over = next.past ? pushed(name, side, next.past, table.draft(before)) : null;
        const comes = over !== null || !next.gone;
        if (out || comes) table.lay(over ?? next.held ?? table.draft(comes ? next.moved : before), over || out === comes ? 'along' : 'travel');
        // Where nothing can make room for it little by little, only the sheet comes out from under the edge of the window
        // until it is wide enough to be read.
        if (!comes) table.put({ [name]: { x: side === 'l' ? x - sheet.w : x, y: sheet.y, w: sheet.w, h: sheet.h } });
        [now, wanted, out] = [next.moved, !next.gone, comes];
        document.documentElement.dataset.pulls = wanted ? 'edge' : 'gone';
        return true;
      },
      end: (done) => {
        delete document.documentElement.dataset.pulls;
        table.release(() => done && wanted && bringBack(name, now));
      },
    };
  }, { after: PULLED });
  return (
    <button
      ref={thing(which)}
      type="button"
      className={`tongue ${side}`}
      data-tongue={name}
      data-ground={ground}
      aria-label={label}
      data-tip={label}
      data-key={SHEET_KEY[name]}
      data-tip-side={side === 'l' ? 'right' : undefined}
      onClick={() => bringBack(name)}
      {...hands}
    />
  );
}
