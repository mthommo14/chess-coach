// Why every accuracy of this player is lower than it was, said until they put it away, and to nobody after the last day.
import { useState, type MouseEvent } from 'react';

import { Btn, Notice } from '../../ui';
import { isOver, isTold, noteTold } from './told';
import { STRICTER } from './words';

export function Stricter() {
  const [told, setTold] = useState(() => isOver() || isTold());
  if (told) return null;
  const close = ({ currentTarget, detail }: MouseEvent) => {
    // The button goes with what it is about, and a key goes on from the chart.
    if (detail === 0) currentTarget.closest('.section')?.querySelector<HTMLElement>('[data-stop], [role=slider]')?.focus();
    noteTold();
    setTold(true);
  };
  return <Notice action={<Btn look="quiet" onClick={close}>Got it</Btn>}>{STRICTER}</Notice>;
}
