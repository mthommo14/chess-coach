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
import { focusBoard, focusComposer } from './focus';
import { plural, whenText } from './format';
import { invalidate } from './resource';
import { navigate } from './route';
import { showToast } from './toast';
import { Blank, Btn, CoachNote, DockHead, Foot, Skeleton, Turn, Workspace } from './ui';
import { PracticeBoard, PracticeControls, shownMoveName, usePuzzleFeedback } from './usePracticeBoard';

/** The move of a review this puzzle was opened from. */
interface ReviewPlace {
  readonly game: string;
  readonly ply?: number;
}

/** A puzzle set on the same board as the coach, with the puzzle's own panel in the dock. */
export function SolveScreen({ set, from }: { readonly set: string; readonly from: ReviewPlace | null }) {
  const practice = usePractice();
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
            <h2 className="stage-title clip">{puzzle ? sourceOf(puzzle.puzzle) : session.set.title}</h2>
            <small>{puzzle ? (isFinished(puzzle) ? ENDED[puzzle.phase as keyof typeof ENDED] : ratingOf(puzzle.puzzle)) : 'Finished'}</small>
          </>
        ) : (
          <small>{setLoad?.status === 'failed' ? '' : suspended ? 'Puzzle on hold' : 'Loading the puzzle…'}</small>
        )
      }
      board={
        session || suspended ? <PracticeBoard setFeedback={setFeedback} /> : undefined
      }
      below={
        <>
          <div className="row">
            {session ? <Turn fen={shownFen(state)} /> : null}
            {move ? <small className="move-name">{move}</small> : null}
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
        <div className="solve-set">
          <div className="between">
            <h3 className="clip">{session.set.title}</h3>
            <small>{session.index < total ? `${session.index + 1} of ${total}` : 'Finished'}</small>
          </div>
          <div className="steps" role="group" aria-label={`${Object.keys(session.progress.results).length} of ${total} done`}>
            {session.set.puzzles.map((one, index) => {
              const result = session.progress.results[one.id];
              const tone = result ? (result.result === 'solved' ? (result.firstTry ? 'first' : 'helped') : result.result) : index < session.index ? 'done' : 'open';
              const name = `Puzzle ${index + 1}, ${STEP[tone]}`;
              // A finished puzzle can be looked at again; it is not solved or counted twice.
              return (
                <button
                  key={one.id}
                  type="button"
                  className={`step-${tone}`}
                  aria-label={name}
                  title={name}
                  aria-current={index === session.index ? 'step' : undefined}
                  disabled={!result && index !== resumeIndex(session.set, session.progress)}
                  onClick={() => practice.openPuzzle(index)}
                >
                  {index + 1}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      {session ? (
        puzzle ? (
          <PuzzlePanel puzzle={puzzle} session={session} from={from} feedback={feedback} setFeedback={setFeedback} askCoach={askCoach} askWhy={askWhy} />
        ) : (
          <SummaryPanel session={session} />
        )
      ) : (
        <div className="dock-body">
          {setLoad?.status === 'failed' ? (
            <Blank
              alert
              title={setLoad.missing ? 'This set is no longer available' : 'Couldn’t load this set'}
              detail={setLoad.missing ? 'Your other sets are in Puzzles.' : setLoad.message}
              action={
                setLoad.missing ? (
                  <Btn look="primary" onClick={() => navigate({ view: 'puzzles' })}>All sets</Btn>
                ) : (
                  <Btn look="primary" onClick={() => open(set)}>Try again</Btn>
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

const ENDED = { solved: 'Solved', failed: 'Not solved', skipped: 'Skipped' } as const;
const STEP = { first: 'solved first try', helped: 'solved', failed: 'not solved', skipped: 'skipped', done: 'done before', open: 'to do' } as const;

// The label is "Library puzzle · rated 1197" or "From your game vs Alex": the rating has its own place here.
const sourceOf = (puzzle: Puzzle) => puzzleSourceLabel(puzzle).split(' · ')[0]!;
const ratingOf = (puzzle: Puzzle) => (puzzle.source === 'lichess' && puzzle.rating ? `Rated ${puzzle.rating}` : '');

/** What the coach says about the puzzle now. The explanation waits until it is over. */
function noteOf(state: PuzzleState, feedback: Feedback): { readonly title: string; readonly text: string } {
  const { puzzle } = state;
  switch (state.phase) {
    case 'intro':
      return { title: 'Watch the last move', text: 'Then it is your turn.' };
    case 'replying':
      return { title: 'Good move', text: 'Keep going.' };
    case 'revealing':
      return { title: 'The solution', text: 'Playing it on the board.' };
    case 'solved':
      return { title: state.mistakes === 0 && state.hints === 0 ? 'Solved first try' : 'Solved', text: puzzle.explanation };
    case 'failed':
    case 'skipped':
      return { title: ENDED[state.phase], text: puzzle.explanation };
    case 'solving': {
      const last = state.wrongMoves.at(-1);
      if (feedback?.kind === 'wrong') return { title: 'Try again', text: last ? `${last.san} is not the move. Look for a better one.` : 'Not that one. Look for a better move.' };
      if (state.hintSquare) return { title: 'A hint', text: `The piece on ${state.hintSquare} is the one to move.` };
      if (puzzle.kind === 'tactic' && state.ply > 0) return { title: 'Your move again', text: `They played ${state.played.at(-1)?.san ?? 'their move'}. Play the next move on the board.` };
      return {
        title: puzzle.lead_in && puzzle.fen_before_lead_in ? `After ${formatLine(puzzle.fen_before_lead_in, [puzzle.lead_in])}` : 'Your move',
        text: 'Play your answer on the board.',
      };
    }
  }
}

/** The move of the game a puzzle was made from: its id is `mine:<game>:<ply>:<kind>`. */
function gamePly(puzzle: Puzzle): number | undefined {
  const ply = Number(puzzle.id.split(':')[2]);
  return Number.isInteger(ply) && ply > 0 ? ply : undefined;
}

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
  const { puzzle: state, session, from } = props;
  const { puzzle } = state;
  const over = isFinished(state);
  const solving = state.phase === 'solving';
  const note = noteOf(state, props.feedback);
  const counts = [
    state.mistakes > 0 ? plural(state.mistakes, 'mistake') : null,
    state.hints > 0 ? plural(state.hints, 'hint') : null,
    state.revealed ? 'solution shown' : null,
  ].filter(Boolean);
  const lastTry = state.wrongMoves.at(-1);
  const [side, task] = puzzlePrompt(puzzle).split(/(?<=to move)\. /) as [string, string];
  return (
    <>
      <div className="dock-body stack">
        {over ? null : (
          <div className="task">
            <span className="task-piece">
              <PieceImage code={puzzle.orientation === 'white' ? 'wK' : 'bK'} size={58} />
            </span>
            <div>
              <h2>{side}</h2>
              <p className="muted">{task}</p>
            </div>
          </div>
        )}
        <CoachNote title={note.title}>
          <p>{note.text}</p>
        </CoachNote>
        {over ? (
          <Answer puzzle={puzzle} session={session} />
        ) : lastTry ? (
          <Btn disabled={!solving || practice.chatBusy} onClick={() => props.askWhy(lastTry.san)}>
            Why not {lastTry.san}?
          </Btn>
        ) : null}
        <div className="between">
          <Btn look="link" onClick={props.askCoach}>
            Ask the coach
          </Btn>
          <small>{counts.join(', ')}</small>
        </div>
      </div>
      {over ? (
        <Foot key="over">
          {from && session.set.puzzles.length === 1 ? (
            <Btn look="primary" className="full" onClick={() => navigate({ view: 'review', ...from })}>
              Back to the review
            </Btn>
          ) : (
            <Btn
              look="primary"
              className="full"
              onClick={() => {
                focusBoard();
                practice.nextPuzzle();
              }}
            >
              {session.index === session.set.puzzles.length - 1 ? 'See how you did' : 'Next puzzle'}
            </Btn>
          )}
        </Foot>
      ) : (
        <Foot key="solving" className="thirds">
          <Btn
            look="plain"
            disabled={!solving || state.hintSquare !== null}
            onClick={() => {
              focusBoard();
              practice.puzzle({ type: 'hint' });
              props.setFeedback({ kind: 'hint', key: Date.now() });
            }}
          >
            Hint
          </Btn>
          <Btn
            look="plain"
            disabled={!solving}
            onClick={() => {
              focusBoard();
              props.setFeedback(null);
              practice.puzzle({ type: 'reveal', now: Date.now() });
            }}
          >
            Solution
          </Btn>
          <Btn
            look="plain"
            disabled={!solving}
            onClick={() => {
              focusBoard();
              practice.puzzle({ type: 'skip', now: Date.now() });
            }}
          >
            Skip
          </Btn>
        </Foot>
      )}
    </>
  );
}

/** The moves that solve it, and what happened in the game it came from. */
function Answer({ puzzle, session }: { readonly puzzle: Puzzle; readonly session: PuzzleSession }) {
  const { dispatch } = usePractice();
  const { game } = puzzle;
  const replaying = session.replay !== null;
  // A puzzle made from the player's own mistake is solved from the other side of the board.
  const switched = puzzle.flavour === 'refute_mine';
  const canPlayOut = puzzle.kind === 'safe_move' && puzzle.played !== null && puzzle.refutation.length > 0;
  const [title, moves] =
    puzzle.kind === 'tactic'
      ? ['Solution', formatLine(puzzle.fen, puzzle.solution)]
      : ['Moves that count', puzzle.acceptable.length > 1 ? puzzle.acceptable.map((move) => move.san).join(', ') : ''];
  return (
    <>
      {moves ? (
        <div className="field">
          <h3>{title}</h3>
          <p className="notation">{moves}</p>
        </div>
      ) : null}
      {switched ? (
        <p className="muted">
          Here you play {puzzle.orientation === 'white' ? 'White' : 'Black'}. In the game you were {puzzle.orientation === 'white' ? 'Black' : 'White'}.
        </p>
      ) : null}
      {game ? (
        <div className="field">
          <div className="between">
            <div className="row">
              <h3>Your game</h3>
              <small>{whenText(game.ended_at)}</small>
            </div>
            <Btn look="link" onClick={() => navigate({ view: 'review', game: game.id, ply: gamePly(puzzle) })}>
              Review it
            </Btn>
          </div>
          {canPlayOut ? (
            <Btn onClick={() => dispatch({ type: 'replay', on: !replaying })}>{replaying ? 'Back to the position' : `See what ${puzzle.played!.san} runs into`}</Btn>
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
    <div className="dock-body stack">
      <div>
        <h2>Set complete</h2>
        <p className="tally">
          {first} of {of}
        </p>
        <p className="muted">Solved first try</p>
      </div>
      {rows.length > 0 ? (
        <ul className="tally-rest">
          {rows.map(([label, count]) => (
            <li key={label} className="between">
              <span>{label}</span>
              <b>{count}</b>
            </li>
          ))}
        </ul>
      ) : null}
      <Btn
        look="primary"
        disabled={practice.chatBusy}
        onClick={() => {
          practice.tellCoach();
          navigate({ view: 'coach' });
        }}
      >
        Tell the coach
      </Btn>
      <Btn onClick={practice.playAgain}>Play it again</Btn>
    </div>
  );
}
