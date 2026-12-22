import { useEffect } from 'react';

import type { Puzzle } from '@/api/types';
import { shownFen, type PuzzleSession } from '@/features/practice/practiceModel';
import { usePractice } from '@/features/practice/PracticeProvider';
import { useArrowKeys, useLineAutoplay, usePuzzleClock } from '@/features/practice/practiceTimers';
import { formatLine } from '@/features/puzzle/moveText';
import { isFinished, type PuzzleState } from '@/features/puzzle/puzzleMachine';
import { type Feedback } from '@/features/puzzle/PuzzleParts';
import { puzzlePrompt, puzzleSourceLabel, resumeIndex, summarise } from '@/features/puzzle/setProgress';

import { PieceImage } from './DeskBoard';
import { focusComposer } from './focus';
import { plural, whenText } from './format';
import { invalidate } from './resource';
import { navigate } from './route';
import { showToast } from './toast';
import { Blank, Btn, DockHead, Glyph, Skeleton, Tag, Turn, useDesk, Workspace } from './ui';
import { PracticeBoard, PracticeControls, shownMoveName, usePuzzleFeedback } from './usePracticeBoard';

/** The move of a review this puzzle was opened from. */
interface ReviewPlace {
  readonly game: string;
  readonly ply?: number;
}

/** A puzzle set on the same board as the coach, with the puzzle's own panel in the dock. */
export function SolveScreen({ set, from }: { readonly set: string; readonly from: ReviewPlace | null }) {
  const practice = usePractice();
  const at = useDesk();
  const { state, setLoad, hydrated } = practice;
  const { activity } = state;
  const session = activity.kind === 'puzzle' && activity.session.set.id === set ? activity.session : null;
  const puzzle = session?.puzzle ?? null;
  const { feedback, setFeedback } = usePuzzleFeedback();
  usePuzzleClock(practice, true);
  useLineAutoplay(practice, true);
  useArrowKeys(practice, true);

  // Opened from an address: the board may hold something else, or nothing yet.
  const open = practice.openSet;
  const suspended = state.suspended?.set.id === set;
  const wanted = hydrated && !session && !suspended && setLoad?.setId !== set;
  useEffect(() => {
    if (wanted) open(set);
  }, [wanted, open, set]);
  // The list shows how far each set has got.
  useEffect(() => () => invalidate('sets'), []);

  const total = session?.set.puzzles.length ?? 0;
  const askCoach = () => {
    navigate({ view: 'coach' });
    focusComposer();
  };
  /** Asks about the last wrong try. The board goes with the message, so the coach knows the puzzle and the move. */
  const askWhy = (san: string) => {
    if (practice.sendMessage(`Why is ${san} not good here?`)) navigate({ view: 'coach' });
    else showToast('The coach is still answering. Ask again in a moment.', 'error');
  };
  const move = shownMoveName(state);
  return (
    <Workspace
      dockLabel="Puzzles"
      above={
        session ? (
          <>
            <b className="stage-title clip">{session.set.title}</b>
            <Tag>{session.index < total ? `${session.index + 1} of ${total}` : 'Finished'}</Tag>
          </>
        ) : (
          <span className="muted">{setLoad?.status === 'failed' ? '' : suspended ? 'Puzzle on hold' : 'Loading the puzzle…'}</span>
        )
      }
      board={
        session || suspended ? (
          <PracticeBoard setFeedback={setFeedback} />
        ) : (
          <div className="board board-empty" style={{ width: at.board, height: at.board }} />
        )
      }
      below={
        <>
          <div className="row">
            {session ? <Turn fen={shownFen(state)} /> : null}
            {move ? <b className="muted move-name">{move}</b> : null}
          </div>
          <PracticeControls />
        </>
      }
    >
      <DockHead title="Puzzles">
        <Btn look="link" onClick={() => navigate(from ? { view: 'review', ...from } : { view: 'puzzles' })}>
          {from ? 'Back to the review' : 'All sets'}
        </Btn>
      </DockHead>
      {session ? (
        <div className="pips" role="group" aria-label={`${Object.keys(session.progress.results).length} of ${total} done`}>
          {session.set.puzzles.map((one, index) => {
            const result = session.progress.results[one.id];
            const tone = result ? (result.result === 'solved' ? (result.firstTry ? 'first' : 'helped') : result.result) : index < session.index ? 'done' : 'open';
            const look = `pip pip-${tone}${index === session.index ? ' pip-now' : ''}`;
            // A finished puzzle can be looked at again; it is not solved or counted twice.
            return result || index === resumeIndex(session.set, session.progress) ? (
              <button key={one.id} type="button" className={look} aria-label={`Puzzle ${index + 1}, ${PIP[tone]}`} aria-current={index === session.index ? 'step' : undefined} onClick={() => practice.openPuzzle(index)} />
            ) : (
              <i key={one.id} className={look} />
            );
          })}
        </div>
      ) : null}
      {session ? (
        puzzle ? (
          <PuzzlePanel puzzle={puzzle} session={session} from={from} feedback={feedback} setFeedback={setFeedback} askCoach={askCoach} askWhy={askWhy} />
        ) : (
          <SummaryPanel session={session} />
        )
      ) : (
        <div className="dock-body pad">
          {setLoad?.status === 'failed' ? (
            <Blank
              alert
              title={setLoad.missing ? 'This set is no longer available' : 'Couldn’t load this set'}
              detail={setLoad.message}
              action={
                setLoad.missing ? (
                  <Btn look="primary" onClick={() => navigate({ view: 'puzzles' })}>All sets</Btn>
                ) : (
                  <Btn look="primary" icon="refresh" onClick={() => open(set)}>Try again</Btn>
                )
              }
            />
          ) : suspended ? (
            <Blank
              title="The coach used your board"
              detail="Your puzzle is kept where you left it."
              action={
                <>
                  <Btn look="primary" onClick={practice.resumeSet}>Back to the puzzle</Btn>
                  <Btn onClick={() => navigate({ view: 'coach' })}>See the coach</Btn>
                </>
              }
            />
          ) : (
            <Skeleton lines={3} width="80%" />
          )}
        </div>
      )}
    </Workspace>
  );
}

/** What the panel says about the puzzle now: one line that never moves, coloured by how it is going. */
function statusOf(puzzle: PuzzleState, feedback: Feedback): { readonly text: string; readonly tone: '' | 'good' | 'bad' } {
  switch (puzzle.phase) {
    case 'intro':
      return { text: 'Watch the last move.', tone: '' };
    case 'replying':
      return { text: 'Good move. Keep going.', tone: 'good' };
    case 'revealing':
      return { text: 'Playing the solution.', tone: '' };
    case 'solved':
      return { text: puzzle.mistakes === 0 && puzzle.hints === 0 ? 'Solved first try' : 'Solved', tone: 'good' };
    case 'failed':
      return { text: 'Not solved', tone: 'bad' };
    case 'skipped':
      return { text: 'Skipped', tone: '' };
    case 'solving':
      if (feedback?.kind === 'wrong') return { text: 'Not that one. Try again.', tone: 'bad' };
      if (puzzle.hintSquare) return { text: `The piece on ${puzzle.hintSquare} is the one to move.`, tone: '' };
      return { text: puzzle.puzzle.kind === 'tactic' && puzzle.ply > 0 ? 'Your move again.' : 'Your move.', tone: '' };
  }
}

const PIP = { first: 'solved first try', helped: 'solved', failed: 'not solved', skipped: 'skipped', done: 'done before', open: 'to do' } as const;

/** The move of the game a puzzle was made from: its id is `mine:<game>:<ply>:<kind>`. */
function gamePly(puzzle: Puzzle): number | undefined {
  const ply = Number(puzzle.id.split(':')[2]);
  return Number.isInteger(ply) && ply > 0 ? ply : undefined;
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function PuzzlePanel(props: {
  readonly puzzle: PuzzleState;
  readonly session: PuzzleSession;
  readonly from: ReviewPlace | null;
  readonly feedback: Feedback;
  readonly setFeedback: (value: Feedback) => void;
  readonly askCoach: () => void;
  readonly askWhy: (san: string) => void;
}) {
  const practice = usePractice();
  const { puzzle: state, session } = props;
  const { puzzle } = state;
  const over = isFinished(state);
  const status = statusOf(state, props.feedback);
  const solving = state.phase === 'solving';
  const counts = [
    state.mistakes > 0 ? plural(state.mistakes, 'mistake') : null,
    state.hints > 0 ? plural(state.hints, 'hint') : null,
    state.revealed ? 'solution shown' : null,
  ].filter(Boolean);
  const lastTry = state.wrongMoves.at(-1);
  const [side, task] = puzzlePrompt(puzzle).split(/(?<=to move\.) /) as [string, string];
  if (over) {
    return (
      <>
        <div className="dock-body pad stack">
          <div className="solve-head" role="status">
            <span className={`verdict-badge${status.tone ? ` solve-${status.tone}` : ''}`}>
              <Glyph name={state.phase === 'solved' ? 'check' : state.phase === 'failed' ? 'close' : 'skip'} size={24} />
            </span>
            <div className="grow">
              <h2 className={status.tone}>{status.text}</h2>
              <p className="muted">{sentence([...counts, puzzleSourceLabel(puzzle)].join(' · '))}</p>
            </div>
          </div>
          <Answer puzzle={puzzle} session={session} />
        </div>
        <div className="dock-foot">
          {props.from && session.set.puzzles.length === 1 ? (
            <Btn look="primary" iconEnd="next" onClick={() => navigate({ view: 'review', ...props.from! })}>
              Back to the review
            </Btn>
          ) : (
            <Btn look="primary" iconEnd="next" onClick={practice.nextPuzzle}>
              {session.index === session.set.puzzles.length - 1 ? 'See how you did' : 'Next puzzle'}
            </Btn>
          )}
          <Btn icon="coach" onClick={props.askCoach}>
            Ask the coach
          </Btn>
        </div>
      </>
    );
  }
  return (
    <>
      <div className="dock-body pad stack mid">
        <div className="solve-head">
          <span className="side-badge">
            <PieceImage code={puzzle.orientation === 'white' ? 'wK' : 'bK'} size={36} />
          </span>
          <div className="grow">
            <h2>{task}</h2>
            <p className="muted">
              {side} {puzzleSourceLabel(puzzle)}
            </p>
          </div>
        </div>
        <p className={`solve-status${status.tone ? ` solve-${status.tone}` : ''}`} role="status">
          {status.text}
          {counts.length > 0 ? <small>{counts.join(' · ')}</small> : null}
        </p>
        {/* Always there, so the panel does not jump when the first wrong move changes what it offers. */}
        {lastTry ? (
          <Btn look="outline" icon="coach" disabled={!solving || practice.chatBusy} onClick={() => props.askWhy(lastTry.san)}>
            Why not {lastTry.san}?
          </Btn>
        ) : (
          <Btn look="outline" icon="coach" onClick={props.askCoach}>
            Ask the coach
          </Btn>
        )}
      </div>
      <div className="dock-foot thirds">
        <Btn
          icon="hint"
          disabled={!solving || state.hintSquare !== null}
          onClick={() => {
            practice.puzzle({ type: 'hint' });
            props.setFeedback({ kind: 'hint', key: Date.now() });
          }}
        >
          Hint
        </Btn>
        <Btn
          icon="eye"
          disabled={!solving}
          onClick={() => {
            props.setFeedback(null);
            practice.puzzle({ type: 'reveal', now: Date.now() });
          }}
        >
          Solution
        </Btn>
        <Btn icon="skip" disabled={!solving} onClick={() => practice.puzzle({ type: 'skip', now: Date.now() })}>
          Skip
        </Btn>
      </div>
    </>
  );
}

/** Why it works, and what happened in the game it came from. */
function Answer({ puzzle, session }: { readonly puzzle: Puzzle; readonly session: PuzzleSession }) {
  const { dispatch } = usePractice();
  const { game } = puzzle;
  const replaying = session.replay !== null;
  // A puzzle made from the player's own mistake is solved from the other side of the board.
  const switched = puzzle.flavour === 'refute_mine';
  const canPlayOut = puzzle.kind === 'safe_move' && puzzle.played !== null && puzzle.refutation.length > 0;
  return (
    <>
      <div className="stack" style={{ gap: 10 }}>
        {switched ? (
          <p className="muted">
            Here you play {puzzle.orientation === 'white' ? 'White' : 'Black'}. In the game you were {puzzle.orientation === 'white' ? 'Black' : 'White'}.
          </p>
        ) : null}
        <p className="explain">{puzzle.explanation}</p>
        <p className="muted">
          {puzzle.kind === 'tactic' ? (
            <>
              Solution: <b className="ink">{formatLine(puzzle.fen, puzzle.solution)}</b>
            </>
          ) : puzzle.acceptable.length > 1 ? (
            <>
              Moves that count: <b className="ink">{puzzle.acceptable.map((move) => move.san).join(', ')}</b>
            </>
          ) : null}
        </p>
      </div>
      {game ? (
        <div className="card">
          <div className="between">
            <b>Your game against {game.opponent}</b>
            <Btn look="link" iconEnd="right" onClick={() => navigate({ view: 'review', game: game.id, ply: gamePly(puzzle) })}>
              Review it
            </Btn>
          </div>
          <small>{whenText(game.ended_at)}</small>
          {canPlayOut ? (
            <Btn look="outline" icon={replaying ? 'undo' : 'play'} onClick={() => dispatch({ type: 'replay', on: !replaying })}>
              {replaying ? 'Back to the position' : `See what ${puzzle.played!.san} runs into`}
            </Btn>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function SummaryPanel({ session }: { readonly session: PuzzleSession }) {
  const practice = usePractice();
  const { set } = session;
  const counts = summarise(set.puzzles, session.progress);
  const here = counts.total - counts.earlier;
  const [first, of] = here === 0 ? [set.solved_first_try, set.count] : [counts.firstTry, here];
  const rows = (
    [
      ['Solved after a mistake or a hint', counts.solvedWithHelp],
      ['Not solved', counts.failed],
      ['Skipped', counts.skipped],
      ['Done before', here === 0 ? 0 : counts.earlier],
    ] as const
  ).filter(([, count]) => count > 0);
  return (
    <>
      <div className="dock-body pad stack mid">
        <div>
          <h2>{set.title}</h2>
          <p className="score">
            <b>
              {first} of {of}
            </b>
            first try
          </p>
        </div>
        {rows.length > 0 ? (
          <ul className="stories">
            {rows.map(([label, count]) => (
              <li key={label} className="between">
                <span>{label}</span>
                <b>{count}</b>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mid-actions">
          <Btn
            look="primary"
            icon="coach"
            disabled={practice.chatBusy}
            onClick={() => {
              practice.tellCoach();
              navigate({ view: 'coach' });
            }}
          >
            Tell the coach
          </Btn>
          <Btn icon="reset" onClick={practice.playAgain}>
            Play it again
          </Btn>
        </div>
      </div>
    </>
  );
}
