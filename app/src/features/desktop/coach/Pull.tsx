// The head of a phone's sheet, and its handle. The sheet follows the finger that has it (pulled.ts), and a press on the handle
// takes it to its other place.
import type { ReactNode } from 'react';

import { usePulledHead } from './pulled';

export function Pull({ up, label, onUp, children }: {
  readonly up: boolean;
  /** What there is more of. */
  readonly label: string;
  readonly onUp: (up: boolean) => void;
  readonly children: ReactNode;
}) {
  const hands = usePulledHead(up, onUp);
  return (
    <header className="pull-head" {...hands}>
      <button type="button" className="pull" aria-label={label} aria-expanded={up} onClick={() => onUp(!up)} />
      {children}
    </header>
  );
}
