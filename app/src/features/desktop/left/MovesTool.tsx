import { seek } from '../drive/actions';
import { useReview } from '../drive/data';
import { OUTCOME } from '../format';
import { gradeOf, isMarked } from '../reviewModel';
import type { Tab } from '../store/model';
import { MoveTable } from './MoveTable';

const SPEED = { rapid: 'Rapid', blitz: 'Blitz', bullet: 'Bullet', daily: 'Daily' } as const;

/** Every move on this board, two to a row. */
export function MovesTool({ tab }: { readonly tab: Tab }) {
  const review = useReview(tab).data;
  const { line, subject } = tab;
  const at = tab.show || tab.trial ? 0 : line.cursor;
  return (
    <>
      {subject.kind === 'game' ? (
        <div className="meta">
          {SPEED[subject.speed]} · {tab.side === 'white' ? 'White' : 'Black'} · {OUTCOME[subject.outcome]}
        </div>
      ) : null}
      {line.moves.length === 0 ? (
        <p>No moves yet.</p>
      ) : (
        <MoveTable
          start={line.start}
          moves={line.moves.map((move, index) => {
            const graded = review?.moves[index];
            return { san: move.san, current: index + 1 === at, grade: graded && isMarked(graded) ? gradeOf(graded) : null, onPick: () => seek(index + 1) };
          })}
        />
      )}
    </>
  );
}
