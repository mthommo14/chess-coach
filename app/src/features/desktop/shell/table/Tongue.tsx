// What looks out from under the edge of the window where a sheet was put away, in its colour. A press brings the sheet back,
// and a hand pulls it in.
import { useRef } from 'react';

import type { SideOf, Thing } from '../../geometry';
import { kept, withSheet } from './kept';
import { isFlat, pulled } from './moving';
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
  /** The browser takes the end of a pull for a press. */
  const wasPulled = useRef(false);
  const { onPointerDown } = usePulled(() => {
    const before = kept.get();
    const open = withSheet(before, name, true);
    const plan = table.draft(open);
    const sheet = plan.things[name];
    if (!sheet) return null;
    wasPulled.current = true;
    const edge = side === 'l' ? sheet.x + sheet.w : sheet.x;
    let [now, out] = [open, false];
    return {
      cursor: 'ew-resize',
      to: (_, { x }) => {
        // From here it is as when its edge is pulled (Grip.tsx). One that comes to lie under the other has its place there.
        const next = isFlat(name, plan) ? { moved: open, gone: false } : pulled(name, { x: x - edge, y: 0 }, plan, open, table.draft);
        if (out || !next.gone) table.lay(table.draft(next.gone ? before : next.moved), out === !next.gone ? 'along' : 'travel');
        // Until it is wide enough to be read, it only comes out from under the edge of the window.
        if (next.gone) table.put({ [name]: { x: side === 'l' ? x - sheet.w : x, y: sheet.y, w: sheet.w, h: sheet.h } });
        [now, out] = [next.moved, !next.gone];
        document.documentElement.dataset.pulls = out ? 'edge' : 'gone';
        return true;
      },
      end: (done) => {
        delete document.documentElement.dataset.pulls;
        table.release(() => done && out && bringBack(name, now));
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
      onPointerDown={(event) => {
        wasPulled.current = false;
        onPointerDown(event);
      }}
      onClick={() => {
        if (!wasPulled.current) bringBack(name);
      }}
    />
  );
}
