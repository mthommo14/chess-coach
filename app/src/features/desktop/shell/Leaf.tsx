// A page of the library: one large sheet over the table, with the board on it at the left, what the page says at the right,
// and the text box at its foot. The board is the one of the table, so it goes to its place here and back again.
import { useState } from 'react';

import { Composer } from '../coach/Composer';
import { Library } from '../library/Library';
import { UnderPlace } from '../library/Page';
import type { LibraryView } from '../store/model';
import { ErrorBoundary } from './ErrorBoundary';
import { thing } from './table/things';
import { Toaster } from './Toaster';

export function Leaf({ view, title, phone, typing, under }: {
  readonly view: LibraryView;
  readonly title: string;
  readonly phone: boolean;
  /** The keyboard of a phone is open, over the pill and what is said there. */
  readonly typing: boolean;
  /** The list of a phone lies over it. */
  readonly under: boolean;
}) {
  /** Where the page says what is on the board. */
  const [place, setPlace] = useState<HTMLElement | null>(null);
  return (
    <section ref={thing('leaf')} className="leaf" data-ground="paper" data-page={view} aria-label={title} inert={under}>
      <div className="on-leaf">
        <ErrorBoundary key={view}>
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
    </section>
  );
}
