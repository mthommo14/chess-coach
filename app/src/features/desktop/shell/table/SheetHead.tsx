// The head of a sheet on the table: what it is, and the handle that it is carried by.
import type { ReactNode } from 'react';

import type { SideOf } from '../../geometry';
import { IconBtn } from '../../ui';
import { putAway, SHEET_KEY } from './sheets';
import { useCarried } from './useCarried';

const NAMES = { talk: 'the coach', score: 'the scoresheet' } as const;

export function SheetHead({ of: name, side, title, children }: {
  readonly of: 'talk' | 'score';
  /** The side of the window that it lies on, and goes over the edge of. */
  readonly side: SideOf;
  readonly title: ReactNode;
  /** Its other buttons. */
  readonly children?: ReactNode;
}) {
  const hands = useCarried(name);
  return (
    <header className="head" {...hands}>
      <div className="named">{title}</div>
      {children}
      <IconBtn className="put-away" icon={side === 'l' ? 'arrow-left-to-line' : 'arrow-right-to-line'} label={`Put ${NAMES[name]} away`} hotkey={SHEET_KEY[name]} onClick={() => putAway(name)} />
    </header>
  );
}
