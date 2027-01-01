// The way back to where a place of a page was entered from, over its title. Escape takes it too.
import { use, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { visit } from '../drive/actions';
import { Icon } from '../Icon';
import type { LibraryView } from '../store/model';
import { useStepOut } from './out';
import { BandPlace } from './Page';

export function Back({ view, at = null, children }: { readonly view: LibraryView; readonly at?: string | null; readonly children: ReactNode }) {
  const band = use(BandPlace);
  const back = () => visit(view, at);
  useStepOut(back);
  const way = (
    <nav className="way-back" aria-label="Back">
      <button type="button" className="filter" onClick={back}>
        <Icon name="arrow-left" size={14} />
        <span className="clip">{children}</span>
      </button>
    </nav>
  );
  return band ? createPortal(way, band) : way;
}
