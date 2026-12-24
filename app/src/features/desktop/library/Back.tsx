// The way back to where a place of a page was entered from, over its title.
import { use, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { visit } from '../drive/actions';
import { Icon } from '../Icon';
import type { LibraryView } from '../store/model';
import { BandPlace } from './Page';

export function Back({ view, at = null, children }: { readonly view: LibraryView; readonly at?: string | null; readonly children: ReactNode }) {
  const band = use(BandPlace);
  const way = (
    <nav className="way-back" aria-label="Back">
      <button type="button" className="filter" onClick={() => visit(view, at)}>
        <Icon name="arrow-left" size={14} />
        {children}
      </button>
    </nav>
  );
  return band ? createPortal(way, band) : way;
}
