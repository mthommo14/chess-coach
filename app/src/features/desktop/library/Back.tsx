// The way back to where a place of a page was entered from, over its title.
import type { ReactNode } from 'react';

import { visit } from '../drive/actions';
import { Icon } from '../Icon';
import type { LibraryView } from '../store/model';

export const Back = ({ view, at = null, children }: { readonly view: LibraryView; readonly at?: string | null; readonly children: ReactNode }) => (
  <nav className="way-back" aria-label="Back">
    <button type="button" className="filter" onClick={() => visit(view, at)}>
      <Icon name="arrow-left" size={14} />
      {children}
    </button>
  </nav>
);
