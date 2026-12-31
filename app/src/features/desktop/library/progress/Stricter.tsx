// Why every accuracy of this player is lower than it was, said until they put it away.
import { useState } from 'react';

import { Btn, Notice } from '../../ui';
import { isTold, noteTold } from './told';
import { STRICTER } from './words';

export function Stricter() {
  const [told, setTold] = useState(isTold);
  if (told) return null;
  const close = () => {
    noteTold();
    setTold(true);
  };
  return <Notice action={<Btn look="quiet" onClick={close}>Got it</Btn>}>{STRICTER}</Notice>;
}
