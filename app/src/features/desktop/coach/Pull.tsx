// The head of a phone's sheet, and its handle. The sheet follows the finger, and the board shrinks by the same measure: up
// there the board is small, with the scoresheet beside it. A press on the handle takes it to its other place.
import type { ReactNode } from 'react';

import { between } from '../geometry';
import { table } from '../shell/table/things';
import { usePulled } from '../shell/table/usePulled';
import { goesAlong } from './raised';

/** A finger that presses is never quite still. */
const STILL = 6;
/** Past its two places the sheet follows the finger with this share of the way. */
const PAST = 0.25;

const held = (share: number) => (share < 0 ? share * PAST : share > 1 ? 1 + (share - 1) * PAST : share);

export function Pull({ up, label, onUp, children }: {
  readonly up: boolean;
  /** What there is more of. */
  readonly label: string;
  readonly onUp: (up: boolean) => void;
  readonly children: ReactNode;
}) {
  const hands = usePulled(
    () => {
      const [low, high] = [table.draft(null, { up: false }).things, table.draft(null, { up: true }).things];
      if (!low.talk || !high.talk || !low.board || !high.board) return null;
      const way = low.talk.y - high.talk.y;
      if (way <= 0) return null;
      const [talk, board] = [{ low: low.talk, high: high.talk }, { low: low.board, high: high.board }];
      const score = low.score && high.score && !high.score.away ? { low: low.score, high: high.score } : null;
      // It can be caught on its way.
      const from = (talk.low.y - (table.mover('talk')?.seen()?.y ?? (up ? talk.high.y : talk.low.y))) / way;
      let far = 0;
      // The names at the board go meanwhile (stage.css). The styles are told here, because a rule that looks for the hand in
      // all of the page is asked again with every change in it.
      document.documentElement.dataset.pulls = 'sheet';
      return {
        to: ({ y }) => {
          far = up ? y : -y;
          const share = held(from - y / way);
          table.put({
            board: between(board.low, board.high, share),
            // As high as it will be up there, so that its words are laid out once and not with every step.
            talk: { ...talk.high, y: talk.low.y - way * share },
            ...(score ? { score: between(score.low, score.high, share) } : {}),
          });
          return true;
        },
        end: (done, _at, speed) => {
          delete document.documentElement.dataset.pulls;
          const goes = done && goesAlong(far, up ? speed.y : -speed.y);
          table.release(() => goes && onUp(!up));
        },
      };
    },
    { after: STILL },
  );
  return (
    <header className="pull-head" {...hands}>
      <button type="button" className="pull" aria-label={label} aria-expanded={up} onClick={() => onUp(!up)} />
      {children}
    </header>
  );
}
