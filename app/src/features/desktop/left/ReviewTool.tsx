import type { GameReview } from '@/api/types';
import { useSite } from '@/api/site';

import { GradeMark } from '../board/GradeMark';
import { plays, replay, retry, seek, show } from '../drive/actions';
import { useReview } from '../drive/data';
import { bestShow, whyShow } from '../drive/shows';
import { dayText, firstSentences, OUTCOME, plyName, timeText } from '../format';
import { Icon } from '../Icon';
import { isGoing, startJob, useJobs } from '../jobs';
import { reload } from '../resource';
import { gradeName, gradeOf, isBad, nextStop, previousStop, worthMarking } from '../reviewModel';
import { leaveShow } from '../store/layers';
import type { Tab } from '../store/model';
import { workspace } from '../store/workspace';
import { Btn, Failed, Skeleton } from '../ui';
import { Graph } from './Graph';

export function ReviewTool({ tab }: { readonly tab: Tab }) {
  const { data, error } = useReview(tab);
  if (!data) {
    if (error && tab.subject.kind === 'game') {
      const { id } = tab.subject;
      return <Failed onRetry={() => reload(`game:${id}`)}>{error}</Failed>;
    }
    return <Skeleton label="Loading the game" lines={4} />;
  }
  if (!data.analysed) return <Unanalysed review={data} />;
  return tab.retry === null ? <Moment review={data} ply={tab.line.cursor} /> : <Again review={data} ply={tab.retry} replays={tab.last !== null} />;
}

/** The move on the board: how good it was, what followed from it, and the way to the next one worth a stop. */
function Moment({ review, ply }: { readonly review: GameReview; readonly ply: number }) {
  const move = review.moves[ply - 1];
  const grade = move ? gradeOf(move) : null;
  const marked = grade !== null && worthMarking(grade);
  const bad = grade !== null && isBad(grade);
  const next = nextStop(review.moves, ply);
  const before = previousStop(review.moves, ply);
  return (
    <div className="review">
      {move && grade ? (
        <>
          <h1>
            {marked ? <GradeMark grade={grade} /> : null}
            {plyName(ply, move.san)} <em className={grade}>{gradeName(grade)}</em>
          </h1>
          <p>{firstSentences(move.comment, 1)}</p>
        </>
      ) : (
        <>
          <h1>{OUTCOME[review.outcome]}</h1>
          <p>
            {timeText(review.time_control)} · {review.color === 'white' ? 'White' : 'Black'} · {dayText(review.ended_at)}
          </p>
        </>
      )}
      <div className="actions">
        {bad ? (
          <Btn look="primary" icon="play" onClick={() => show(whyShow(review, ply, plays()))}>
            Why is this bad?
          </Btn>
        ) : null}
        {bad && move?.by === 'you' ? (
          <Btn icon="undo-2" onClick={() => retry(ply)}>
            Retry
          </Btn>
        ) : null}
        {!bad && next !== null && ply === 0 ? (
          <Btn look="primary" icon="chevron-right" onClick={() => seek(next)}>
            First mistake
          </Btn>
        ) : null}
      </div>
      <Graph moves={review.moves} ply={ply} grade={bad ? grade : null} onSeek={seek} />
      <div className="stop">
        <button type="button" className="icon-btn" aria-label="The mistake before" aria-disabled={before === null || undefined} onClick={() => before !== null && seek(before)}>
          <Icon name="chevron-left" />
        </button>
        <button type="button" className="next" aria-disabled={next === null || undefined} onClick={() => next !== null && seek(next)}>
          <span>Next</span>
          <Icon name="chevron-right" />
        </button>
      </div>
    </div>
  );
}

/** Another go at a move, from the position before it. */
function Again({ review, ply, replays }: { readonly review: GameReview; readonly ply: number; readonly replays: boolean }) {
  const best = bestShow(review, ply, plays());
  return (
    <>
      <button type="button" className="return" onClick={() => workspace.change(leaveShow)}>
        <Icon name="arrow-left" />
        Review
      </button>
      <h1>Retry move {Math.ceil(ply / 2)}</h1>
      <div className="actions">
        {replays ? (
          <Btn look="outline" icon="play" onClick={replay}>
            Replay
          </Btn>
        ) : null}
        {best ? (
          <Btn icon="star" onClick={() => show(best)}>
            Best move
          </Btn>
        ) : null}
      </div>
    </>
  );
}

function Unanalysed({ review }: { readonly review: GameReview }) {
  const { hosted } = useSite();
  const job = useJobs().find((one) => one.game_id === review.id);
  const going = job !== undefined && isGoing(job);
  return (
    <>
      <h1>{OUTCOME[review.outcome]}</h1>
      <p>{hosted ? 'Not analysed yet. That happens on your computer.' : going ? (job.total > 0 ? `Move ${Math.ceil(job.done / 2)} of ${Math.ceil(job.total / 2)}` : 'Waiting to start') : (job?.error ?? 'Not analysed yet.')}</p>
      {hosted ? null : (
        <div className="actions">
          <Btn look="primary" icon="crosshair" busy={going} onClick={() => void startJob({ kind: 'game', game: review.id }, OUTCOME[review.outcome].toLowerCase())}>
            {going ? 'Analysing' : job ? 'Retry' : 'Analyse'}
          </Btn>
        </div>
      )}
    </>
  );
}
