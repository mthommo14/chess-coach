// The page before there is an app: the name, a board and the coach's sheet, on the same table as later.
import type { ReactNode } from 'react';

import { Edge, Ranks } from '../../board/Edge';
import { Name } from '../../Brand';
import { focusComposer } from '../../coach/TextBox';
import { holdOf, planAlone, UNMOVED } from '../../geometry';
import { Tip } from '../../Tip';
import { Skips } from '../Skips';
import { thing, useTable } from '../table/things';
import { Toaster } from '../Toaster';
import { useViewport } from '../viewport';

const NOTHING_LIES = {};

export function Alone({ board, under, foot, children }: {
  readonly board: (size: number) => ReactNode;
  /** One line under the board. */
  readonly under: ReactNode;
  /** The text box, where there is somebody to talk to. */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}) {
  const { above, ...frame } = useViewport();
  const hold = holdOf(frame);
  const typing = hold === 'table' ? null : above;
  const plan = planAlone(frame, typing?.height ?? null);
  useTable(plan, NOTHING_LIES, UNMOVED);
  return (
    <div className="cc app first" data-hold={hold} data-typing={typing ? '' : undefined} style={typing ? { top: typing.top } : undefined}>
      {foot ? <Skips onText={focusComposer} /> : null}
      {hold === 'phone' ? (
        <header className="brand" data-ground="table">
          <Name />
        </header>
      ) : null}
      <main ref={thing('board')} className="stage" id="board" aria-label="Board">
        <Ranks orientation="white" />
        {board(plan.size)}
        <Edge cp={null} orientation="white" hidden numbers={false} />
        <p className="under-it" data-ground="table" role="status">{under}</p>
      </main>
      <section ref={thing('talk')} className="sheet" data-ground="paper" data-hold={hold} aria-label="Coach">
        {/* Where a thread will have its name. */}
        {hold === 'table' ? (
          <header className="head">
            <Name />
          </header>
        ) : null}
        <div className="middle">
          <div className="scroll" tabIndex={-1}>{children}</div>
        </div>
        <Toaster />
        {foot}
      </section>
      <Tip />
    </div>
  );
}
