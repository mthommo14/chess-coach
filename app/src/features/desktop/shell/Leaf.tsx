// A page of the library: one large sheet over the table, with the board on it at the left, what the page says at the right,
// and the text box at its foot. The board is the one of the table, so it goes to its place here and back again. The sheet
// grows out of the pill and folds back into it (shell/fold/fold.ts), and each page is a sheet of its own.
import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';

import { useAppearance, wornColor } from '../appearance';
import { Composer } from '../coach/Composer';
import { Library } from '../library/Library';
import { BandPlace, UnderPlace } from '../library/Page';
import { SmallBoard } from '../Mini';
import { shownFen, shownMove } from '../store/line';
import type { LibraryView } from '../store/model';
import { usePick } from '../store/pick';
import { tintOf } from '../store/threads';
import { useBoard } from '../store/workspace';
import { ErrorBoundary } from './ErrorBoundary';
import { leafRef } from './fold/fold';
import { Toaster } from './Toaster';

/**
 * The board of the page as it was last seen on it. The board on the table is that of the thread again as soon as the page
 * begins to fold, and without this there would be a hole in the sheet. Nothing of it is drawn before that.
 */
function LastBoard({ size }: { readonly size: number }) {
  const board = useBoard();
  const wood = wornColor(useAppearance(), usePick(tintOf));
  const last = shownMove(board);
  return (
    <div className="last-board" data-thread={wood} aria-hidden>
      <SmallBoard fen={shownFen(board)} flip={board.orientation === 'black'} last={last && `${last.from}${last.to}`} size={size} />
    </div>
  );
}

const ON_BOARD = '[data-stop][aria-current=true]';

/**
 * The buttons under the board are about the row that is on it, and Tab points at the next list on its way there. Shift Enter
 * goes to them at once, and back to that row. Any other row, and one on a page without room for them, keeps the key.
 */
function useUnder() {
  const row = useRef<HTMLElement | null>(null);
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' || !event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    const at = event.target as HTMLElement;
    const back = at.closest('.under-board') !== null;
    if (!back && !at.closest(ON_BOARD)) return;
    const under = event.currentTarget.querySelector('.under-board')!;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ON_BOARD)];
    const last = row.current?.isConnected ? row.current : null;
    const to = back ? (rows.find((one) => one === last) ?? rows[0] ?? last) : under.querySelector<HTMLElement>('button:not(:disabled)');
    if (!to || getComputedStyle(under).display === 'none') return;
    event.preventDefault();
    if (!back) row.current = at;
    to.focus();
  };
}

/** Keyed by its view. While it folds back it is as it was, so everything that it is laid out by stands on itself. */
export function Leaf({ view, title, size, boarded, banded, phone, typing, under }: {
  readonly view: LibraryView;
  readonly title: string;
  /** The side of the board, and whether that lies on it. */
  readonly size: number;
  readonly boarded: boolean;
  /** It lies in the corner at the top, and the title of the page beside it. */
  readonly banded: boolean;
  readonly phone: boolean;
  /** The keyboard of a phone is open, over the pill and what is said there. */
  readonly typing: boolean;
  /** The list of a phone lies over it. */
  readonly under: boolean;
}) {
  /** Where the page says what is on the board. */
  const [place, setPlace] = useState<HTMLElement | null>(null);
  /** In a hand, beside the small board. */
  const [band, setBand] = useState<HTMLElement | null>(null);
  const onKeyDown = useUnder();
  return (
    // It belongs to no thread, so only the boards on it have a colour.
    <section ref={leafRef} className="leaf" data-thread="plain" data-ground="paper" data-page={view} data-boarded={boarded ? '' : undefined} aria-label={title} inert={under} onKeyDown={onKeyDown} style={{ '--b': `${size}px` } as CSSProperties}>
      {banded ? <div ref={setBand} className="band" /> : null}
      <div className="on-leaf">
        <ErrorBoundary>
          <div className="scroll" tabIndex={-1}>
            <UnderPlace value={place}>
              <BandPlace value={band}>
                <Library view={view} />
              </BandPlace>
            </UnderPlace>
          </div>
        </ErrorBoundary>
        {typing ? <Toaster /> : null}
        <Composer talk phone={phone} />
      </div>
      <div ref={setPlace} className="under-board" />
      <LastBoard size={size} />
      <i className="dusk" aria-hidden />
    </section>
  );
}
