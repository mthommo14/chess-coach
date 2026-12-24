// A finger that takes the bar at the foot of a phone and pulls it up has the menu coming out of it, as far open as the finger
// has gone, and one that takes the menu pushes it back in. It can be caught on its way.
import { goesAlong } from '../../coach/raised';
import { table } from '../table/things';
import { usePulled, type Pull } from '../table/usePulled';
import { fold } from './fold';
import { barBox, menuBox } from './measure';
import { menu } from './menu';

/** A finger that presses is never quite still. */
const STILL = 6;
/** Past its two places the menu follows the finger with this share of the way. */
const PAST = 0.25;

/** The bar is never less than a bar. */
export const heldAt = (share: number): number => (share < 0 ? 0 : share > 1 ? 1 + (share - 1) * PAST : share);

function begin(): Pull | null {
  const plan = table.plan();
  const was = menu.now();
  const width = menu.drawn()?.width ?? menu.width();
  const [bar, open] = plan && plan.hold !== 'table' && was?.what !== 'keys' ? [barBox(plan, width), menuBox(plan, { what: 'places', width })] : [];
  if (!bar || !open) return null;
  const up = was === null;
  const from = fold.share(bar, open);
  let far = 0;
  let taken = false;
  return {
    to({ x, y }) {
      far = up ? -y : y;
      if (!taken) {
        // To a side, or against the edge, there is nothing to pull.
        if (far <= 0 || Math.abs(x) > Math.abs(y)) return false;
        taken = true;
        menu.open('places', { held: true, typing: false });
      }
      fold.hold(heldAt(from - y / (open.h - bar.h)), bar, open);
      return true;
    },
    end(done, _at, speed) {
      const goes = done && goesAlong(far, up ? -speed.y : speed.y);
      table.release(() => {
        if (!taken) return;
        if (goes === up) menu.open('places', { typing: false });
        else menu.leave();
      });
    },
  };
}

/** A list that scrolls goes with the finger, and in the field a finger puts the cursor somewhere. */
const isBare = (target: Element) => target.closest('.finds, [data-low] > .menu-places, input') === null;

export const usePulledMenu = () => usePulled(begin, { after: STILL, on: isBare });
