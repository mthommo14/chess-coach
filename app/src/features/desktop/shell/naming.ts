// Whether the keyboard of a phone is up for a name (Rename.tsx) and not for the coach. It slides away only after its field is
// gone, so that is asked of the field that had the focus last.
import { useSyncExternalStore } from 'react';

import { FIELDS } from './pageKeys';

let named = false;

function onField(listener: () => void) {
  const heard = ({ target }: FocusEvent) => {
    const field = target as Element;
    if (!field.matches(FIELDS)) return;
    named = field.matches('.rename');
    listener();
  };
  document.addEventListener('focusin', heard);
  return () => document.removeEventListener('focusin', heard);
}

export const useNaming = (): boolean => useSyncExternalStore(onField, () => named, () => false);
