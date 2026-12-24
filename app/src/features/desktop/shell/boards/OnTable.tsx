// A board on the table: the one on show, or one of two that lie beside each other. Both of these can be played on and gone
// through. The one that was touched last is meant: the pill stands under it, and the scoresheet and the coach speak of it.
import type { ReactNode } from 'react';

import { Stage } from '../../board/Stage';
import { showBoard } from '../../drive/actions';
import { putBack } from '../../drive/boards';
import type { Plan } from '../../geometry';
import { tabNames } from '../../store/names';
import { usePick } from '../../store/pick';
import { activeThread } from '../../store/threads';
import { OnBoard } from '../../store/workspace';
import type { ThreadColor } from '../../threads';
import { ErrorBoundary } from '../ErrorBoundary';
import { thing } from '../table/things';
import type { useFocusKept } from '../Skips';

export function OnTable({ at, id, meant, two, plan, worn, away, under = false, kept, children }: {
  readonly at: 'board' | 'beside';
  readonly id: string;
  /** It is the one that everything else is about. */
  readonly meant: boolean;
  readonly two: boolean;
  readonly plan: Plan;
  readonly worn: ThreadColor;
  /** Something lies over it, or it is off the table. */
  readonly away: boolean;
  /** `children` lie over the board, and nothing under them can be reached. */
  readonly under?: boolean;
  readonly kept: ReturnType<typeof useFocusKept>;
  readonly children?: ReactNode;
}) {
  const name = usePick((space) => {
    const thread = activeThread(space);
    return two ? (tabNames(thread)[thread.boards.findIndex((board) => board.id === id)] ?? null) : null;
  });
  const Tag = at === 'board' ? 'main' : 'section';
  const touched = meant ? undefined : () => showBoard(id);
  return (
    <Tag
      ref={thing(at)}
      className="stage"
      id={meant ? 'board' : undefined}
      aria-label={name === null ? 'Board' : `Board: ${name}`}
      data-thread={worn}
      inert={away}
      onPointerDownCapture={touched}
      onFocusCapture={touched}
      // A piece goes with the hand. The browser would carry off the text that is chosen on the page instead.
      onDragStart={(event) => event.preventDefault()}
      {...kept}
    >
      <div className="still" inert={under}>
        <OnBoard value={two ? id : null}>
          <ErrorBoundary key={id}>
            <Stage size={plan.size} names={plan.names} name={name} />
          </ErrorBoundary>
        </OnBoard>
      </div>
      {children}
      {name === null ? null : (
        <div className="which" data-meant={meant || undefined}>
          <b className="clip">{name}</b>
          <button type="button" onClick={() => putBack(id)}>Put it back</button>
        </div>
      )}
    </Tag>
  );
}
