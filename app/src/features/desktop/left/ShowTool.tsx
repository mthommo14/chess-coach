import { plays, show as start, stepTo } from '../drive/actions';
import { useReview } from '../drive/data';
import { bestShow, whyShow } from '../drive/shows';
import { scoreText } from '../format';
import { Icon } from '../Icon';
import { GRADE_SYMBOL, gradeOf } from '../reviewModel';
import { endShow, leaveShow } from '../store/layers';
import { nameAt } from '../store/line';
import type { Show, Tab } from '../store/model';
import { workspace } from '../store/workspace';
import { Btn } from '../ui';

const SOURCE = { play: 'Play', game: 'Review', puzzles: 'Puzzle', lesson: 'Lesson' } as const;

/** A line being shown, a row for each move, with White's score after it. */
export function ShowTool({ show, tab }: { readonly show: Show; readonly tab: Tab }) {
  const review = useReview(tab).data;
  const line = { start: show.start, moves: show.steps.map((step) => ({ ...step, by: 'coach' as const, note: null })) };
  // The move of the game this is about, for the other side of the question.
  const ply = review?.moves.find((move) => move.fen_before === show.start)?.ply ?? null;
  const moved = ply === null ? null : (review?.moves[ply - 1] ?? null);
  const grade = show.kind === 'why' && moved?.uci === show.steps[0]?.uci && moved ? gradeOf(moved) : null;
  const other = review && ply !== null ? (show.kind === 'why' ? bestShow(review, ply, plays()) : show.kind === 'best' ? whyShow(review, ply, plays()) : null) : null;
  const game = tab.subject.kind === 'game' && ply !== null;
  return (
    <>
      <button type="button" className="return" onClick={() => workspace.change(leaveShow)}>
        <Icon name="arrow-left" />
        {SOURCE[tab.subject.kind]}
      </button>
      <h1>
        {show.title} {grade ? <em className={grade}>{GRADE_SYMBOL[grade]}</em> : null}
      </h1>
      {show.steps.length > 0 ? (
        <div className="sequence" role="list">
          <button type="button" className="before" aria-current={show.at === 0 ? 'step' : undefined} onClick={() => stepTo(0)}>
            Before <small>{show.startCp === null ? null : scoreText(show.startCp)}</small>
          </button>
          {show.steps.map((step, index) => {
            const [number, name] = split(nameAt(line, index + 1)!);
            const now = show.at === index + 1;
            return (
              <button key={index} type="button" className={`ply${now ? ' now' : ''}`} aria-current={now ? 'step' : undefined} onClick={() => stepTo(index + 1)}>
                <small>{number}</small>
                <b>{name}</b>
                <small>{step.cp === null ? null : scoreText(step.cp)}</small>
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="actions">
        <Btn look="outline" icon="undo-2" onClick={() => workspace.change(endShow)}>
          {game ? 'Retry' : 'Done'}
        </Btn>
        {other ? (
          <Btn icon={show.kind === 'why' ? 'star' : 'play'} onClick={() => start(other)}>
            {show.kind === 'why' ? 'Best move' : 'Why is it bad?'}
          </Btn>
        ) : null}
      </div>
    </>
  );
}

/** "19..." and "Nf3+" for "19...Nf3+". */
function split(name: string): readonly [string, string] {
  const at = name.lastIndexOf('.') + 1;
  return [name.slice(0, at), name.slice(at)];
}
