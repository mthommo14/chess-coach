// A page of the library: one large sheet over the table, with the board on it at the left, what the page says at the right,
// and the text box at its foot. The board is the one of the table, so it goes to its place here and back again. The sheet
// grows out of the pill and folds back into it (shell/fold/fold.ts), and each page is a sheet of its own.
import { useState, type CSSProperties } from 'react';

import { Composer } from '../coach/Composer';
import { Library } from '../library/Library';
import { UnderPlace } from '../library/Page';
import type { LibraryView } from '../store/model';
import { ErrorBoundary } from './ErrorBoundary';
import { leafRef } from './fold/fold';
import { Toaster } from './Toaster';

/** Keyed by its view. While it folds back it is as it was, so everything that it is laid out by stands on itself. */
export function Leaf({ view, title, size, boarded, phone, typing, under }: {
  readonly view: LibraryView;
  readonly title: string;
  /** The side of the board, and whether that lies on it. */
  readonly size: number;
  readonly boarded: boolean;
  readonly phone: boolean;
  /** The keyboard of a phone is open, over the pill and what is said there. */
  readonly typing: boolean;
  /** The list of a phone lies over it. */
  readonly under: boolean;
}) {
  /** Where the page says what is on the board. */
  const [place, setPlace] = useState<HTMLElement | null>(null);
  return (
    <section ref={leafRef} className="leaf" data-ground="paper" data-page={view} data-boarded={boarded ? '' : undefined} aria-label={title} inert={under} style={{ '--b': `${size}px` } as CSSProperties}>
      <div className="on-leaf">
        <ErrorBoundary>
          <div className="scroll" tabIndex={-1}>
            <UnderPlace value={place}>
              <Library view={view} />
            </UnderPlace>
          </div>
        </ErrorBoundary>
        {typing ? <Toaster /> : null}
        <Composer talk phone={phone} />
      </div>
      <div ref={setPlace} className="under-board" />
      <i className="dusk" aria-hidden />
    </section>
  );
}
