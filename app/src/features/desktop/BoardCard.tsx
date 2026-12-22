import type { BoardEvent } from '@/api/types';
import { eventLabel } from '@/features/practice/eventLabel';
import type { PracticeState } from '@/features/practice/practiceModel';
import { usePractice } from '@/features/practice/PracticeProvider';

import { Diagram } from './Catalog';
import { focusBoard } from './focus';
import { Icon } from './Icon';
import { Btn, IconBtn } from './ui';

/** How far along a coach's line the board is, or null when it shows something else. */
function stepOn(state: PracticeState, event: BoardEvent): number | null {
  const { activity, moves, cursor } = state;
  if (activity.kind !== 'line' || activity.event.id !== event.id) return null;
  return moves.slice(0, cursor).every((move, index) => move.uci === event.moves[index]?.uci) ? cursor : null;
}

function putOnBoard(practice: ReturnType<typeof usePractice>, event: BoardEvent) {
  focusBoard();
  practice.openEvent(event);
}

/** What the coach put on the board, at that point in its answer: a line to click through, or a position. */
export function BoardCard({ event }: { readonly event: BoardEvent }) {
  const practice = usePractice();
  const at = stepOn(practice.state, event);
  if (event.kind !== 'line') return <Still event={event} />;
  const go = (ply: number) => {
    if (at === null) practice.openEvent(event);
    practice.dispatch({ type: 'go', ply });
  };
  const [, turn, , , , number] = event.fen.split(' ');
  const offset = turn === 'b' ? 1 : 0;
  const first = Number(number) || 1;
  const cells = [...Array<null>(offset).fill(null), ...event.moves];
  return (
    <div className="variation" data-testid="board-snapshot-line">
      <small className="row">
        <Icon name="git-branch" />
        <span className="grow clamp-2">{event.caption}</span>
        <span className="nowrap">{eventLabel(event)}</span>
      </small>
      <div className="line-grid">
        {cells.map((move, index) => {
          const ply = index - offset + 1;
          return [
            index % 2 === 0 ? <small key={`n${index}`}>{first + index / 2}.</small> : null,
            move ? (
              <button key={index} type="button" className="san" aria-current={at === ply ? 'step' : undefined} onClick={() => go(ply)}>
                {move.san}
              </button>
            ) : (
              <span key={index} className="muted">…</span>
            ),
          ];
        })}
      </div>
      <div className="between">
        <small>{at === null ? 'Not on the board now' : 'On the board'}</small>
        {at === null ? (
          <Btn className="small" onClick={() => putOnBoard(practice, event)}>
            Show it
          </Btn>
        ) : (
          <div className="tools">
            <IconBtn icon="chevron-left" label="Back one move" disabled={at === 0} onClick={() => go(at - 1)} />
            <IconBtn icon="chevron-right" label="Forward one move" disabled={at === event.moves.length} onClick={() => go(at + 1)} />
          </div>
        )}
      </div>
    </div>
  );
}

function Still({ event }: { readonly event: BoardEvent }) {
  const practice = usePractice();
  const { activity } = practice.state;
  const on = activity.kind !== 'free' && activity.kind !== 'puzzle' && activity.event.id === event.id;
  return (
    <div className="variation still" data-testid={`board-snapshot-${event.kind}`}>
      <Diagram fen={event.fen} orientation={event.orientation} />
      <div>
        <small>{eventLabel(event)}</small>
        <b>{event.caption}</b>
        {event.kind === 'find_move' ? <small>{`${event.fen.split(' ')[1] === 'b' ? 'Black' : 'White'} to move. ${event.prompt ?? ''}`}</small> : null}
        {on ? (
          <small>On the board</small>
        ) : (
          <Btn className="small" onClick={() => putOnBoard(practice, event)}>
            Show it
          </Btn>
        )}
      </div>
    </div>
  );
}
