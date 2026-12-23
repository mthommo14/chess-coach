// The keys of the whole page. A part that uses the arrows itself, such as the board or a list, keeps them.
import { useEffect } from 'react';

import { focusComposer } from '../coach/Composer';
import { flip } from '../board/Controls';
import { goBack, stepBy } from '../drive/actions';
import { leaveShow, pauseShow, playShow } from '../store/layers';
import { go } from '../store/line';
import { activeTab, closeLibrary } from '../store/tabs';
import { workspace } from '../store/workspace';

const { change, update } = workspace;

/** Out of whatever was entered last. */
function leave() {
  const space = workspace.get();
  const tab = activeTab(space);
  if (space.library) update(closeLibrary);
  else if (tab.show || tab.retry !== null) change(leaveShow);
  else if (tab.trial) goBack();
}

const MOVES: Readonly<Record<string, () => void>> = {
  ArrowLeft: () => stepBy(-1),
  ArrowRight: () => stepBy(1),
  Home: () => change((tab) => go(tab, 0)),
  End: () => change((tab) => go(tab, Number.MAX_SAFE_INTEGER)),
  f: () => change(flip),
  '/': focusComposer,
  ' ': () => change((tab) => (tab.show?.playing ? pauseShow(tab) : playShow(tab))),
};

export function useKeys(search: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        event.preventDefault();
        search();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // A menu or the search box closes itself.
      if (document.querySelector(':popover-open, dialog[open]')) return;
      const at = event.target as HTMLElement;
      const typing = at.matches('input:not([type=checkbox]), textarea, select');
      if (key === 'Escape') {
        if (typing) at.blur();
        else leave();
        return;
      }
      if (typing || (key === ' ' && at.closest('button, a, [role=slider]'))) return;
      if (key === ' ' && !workspace.active().show) return;
      const move = MOVES[key];
      if (!move) return;
      event.preventDefault();
      move();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [search]);
}
