import { api } from '@/api/client';
import type { WrongMove } from '@/api/types';
import { isFinished } from '@/features/puzzle/puzzleMachine';
import type { PuzzleSession } from '@/features/puzzle/session';
import { coachSummaryMessage, furthestIndex, summarise } from '@/features/puzzle/setProgress';

import { ask } from '../coach/turns';
import { hint, plays, reveal, show, skip } from '../drive/actions';
import { useSet } from '../drive/data';
import { lastMoveName, missShow } from '../drive/shows';
import { firstSentences, hintText } from '../format';
import { Icon } from '../Icon';
import { reload, useResource } from '../resource';
import { gradeName, type Grade } from '../reviewModel';
import { moveName } from '../store/line';
import { colorName, type Tab } from '../store/old';
import { missOf, openPuzzle, playSetAgain, sessionOf } from '../store/subjects';
import { workspace } from '../store/workspace';
import { Btn, Failed, Skeleton } from '../ui';

const go = (index: number) => workspace.change((tab) => openPuzzle(tab, index, Date.now()));

export function PuzzleTool({ tab }: { readonly tab: Tab }) {
  const { error } = useSet(tab);
  const session = sessionOf(tab);
  if (!session) {
    if (error && tab.subject.kind === 'puzzles') {
      const { id } = tab.subject;
      return <Failed onRetry={() => reload(`set:${id}`)}>{error}</Failed>;
    }
    return <Skeleton label="Loading the puzzles" lines={4} />;
  }
  const { puzzle } = session;
  if (!puzzle) return <Summary session={session} tab={tab} />;
  const miss = missOf(tab);
  return (
    <>
      {isFinished(puzzle) ? <Finished session={session} /> : miss ? <Miss key={`${miss.fen}${miss.uci}`} miss={miss} hintSquare={puzzle.hintSquare} /> : <Solving tab={tab} session={session} />}
      <Places session={session} />
    </>
  );
}

function Solving({ tab, session }: { readonly tab: Tab; readonly session: PuzzleSession }) {
  const { puzzle, phase, hintSquare, fen } = session.puzzle!;
  const after = lastMoveName(tab);
  const several = puzzle.kind === 'safe_move' && puzzle.acceptable.length > 1;
  return (
    <>
      <h1>{colorName(puzzle.orientation)} to move</h1>
      <p>{hintSquare ? hintText(fen, hintSquare) : several ? `Find one of the ${puzzle.acceptable.length} best moves.` : after ? `After ${after}` : 'Find the best move.'}</p>
      <div className="actions">
        {hintSquare ? null : (
          <Btn look="outline" icon="lightbulb" disabled={phase !== 'solving'} onClick={hint}>
            Hint
          </Btn>
        )}
        <Btn icon="eye" disabled={phase !== 'solving'} onClick={reveal}>
          Solution
        </Btn>
        <Btn onClick={skip}>Skip</Btn>
      </div>
    </>
  );
}

/** A wrong move stays in the puzzle: what it runs into, and another try. */
function Miss({ miss, hintSquare }: { readonly miss: WrongMove; readonly hintSquare: string | null }) {
  const { data } = useResource(`miss:${miss.fen} ${miss.uci}`, () => api.wrongMove(miss.fen, miss.uci));
  const grade = data?.label ? (data.label.toLowerCase() as Grade) : null;
  return (
    <>
      <h1>
        {moveName(miss.fen, miss.san)} {grade ? <em className={grade}>{gradeName(grade)}</em> : null}
      </h1>
      <p>{data ? firstSentences(data.comment, 1) : 'Not the one.'}</p>
      {hintSquare ? <p>{hintText(miss.fen, hintSquare)}</p> : null}
      <div className="actions">
        {data && data.line.length > 1 ? (
          <Btn look="primary" icon="play" onClick={() => show(missShow(miss.fen, data, plays()))}>
            Why is this bad?
          </Btn>
        ) : null}
        {hintSquare ? null : (
          <Btn icon="lightbulb" onClick={hint}>
            Hint
          </Btn>
        )}
        <Btn icon="eye" onClick={reveal}>
          Solution
        </Btn>
      </div>
    </>
  );
}

const ENDED = { solved: 'Solved', failed: 'Solution', skipped: 'Skipped' } as const;

function Finished({ session }: { readonly session: PuzzleSession }) {
  const { puzzle, phase } = session.puzzle!;
  const last = session.index + 1 >= session.set.puzzles.length;
  return (
    <>
      <h1>{ENDED[phase as keyof typeof ENDED]}</h1>
      <p>{firstSentences(puzzle.explanation, 2)}</p>
      <div className="actions">
        <Btn look="primary" icon="chevron-right" onClick={() => go(session.index + 1)}>
          {last ? 'Finish' : 'Next'}
        </Btn>
      </div>
    </>
  );
}

function Summary({ session, tab }: { readonly session: PuzzleSession; readonly tab: Tab }) {
  const { set, progress } = session;
  const counts = summarise(set.puzzles, progress);
  // Played somewhere else: only the server's count is known.
  const elsewhere = counts.earlier === counts.total;
  const rest = [
    counts.solvedWithHelp > 0 && `${counts.solvedWithHelp} with help`,
    counts.failed > 0 && `${counts.failed} shown`,
    counts.skipped > 0 && `${counts.skipped} skipped`,
  ].filter(Boolean);
  return (
    <>
      <div className="meta">{set.title}</div>
      <h1>
        {elsewhere ? set.solved_first_try : counts.firstTry} of {counts.total} first try
      </h1>
      <p>{rest.join(', ')}</p>
      <div className="actions">
        <Btn look="outline" icon="rotate-ccw" onClick={() => workspace.change((now) => playSetAgain(now, Date.now()))}>
          Play again
        </Btn>
        <Btn icon="message-square" disabled={tab.chat.turn.status !== 'idle'} onClick={() => ask(tab.id, coachSummaryMessage(set, progress))}>
          Tell the coach
        </Btn>
      </div>
      <Places session={session} />
    </>
  );
}

const SAID = { solved: 'solved', failed: 'solution shown', skipped: 'skipped' } as const;
const MARK = { solved: 'check', failed: 'x', skipped: 'chevron-right' } as const;

/** Where the player is in the set. Finished ones can be looked at again. */
function Places({ session }: { readonly session: PuzzleSession }) {
  const { set, progress, index: here } = session;
  const furthest = furthestIndex(set, progress);
  return (
    <div className="progress" role="group" aria-label="Puzzles in this set">
      {set.puzzles.map((puzzle, index) => {
        const result = progress.results[puzzle.id]?.result;
                return (
          <button
            key={puzzle.id}
            type="button"
            className={result}
            aria-current={index === here ? 'step' : undefined}
            aria-label={`Puzzle ${index + 1}${result ? `, ${SAID[result]}` : ''}`}
            disabled={index > furthest}
            onClick={() => go(index)}
          >
            {result && index !== here ? <Icon name={MARK[result]} /> : index + 1}
          </button>
        );
      })}
    </div>
  );
}
