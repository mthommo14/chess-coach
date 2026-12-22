import { useEffect, useRef } from 'react';

import type { Puzzle } from '@/api/types';
import { replayLine, shownFen, type PuzzleSession } from '@/features/practice/practiceModel';
import { usePractice } from '@/features/practice/PracticeProvider';
import { useLineAutoplay, usePuzzleClock } from '@/features/practice/practiceTimers';
import { formatLine } from '@/features/puzzle/moveText';
import { isFinished, isFirstTry, type PuzzleState } from '@/features/puzzle/puzzleMachine';
import { type Feedback } from '@/features/puzzle/PuzzleParts';
import { puzzlePrompt, puzzleSourceLabel, resumeIndex, summarise } from '@/features/puzzle/setProgress';

import { useAsk } from './ask';
import { PieceImage, reducedMotion } from './DeskBoard';
import { focusBoard } from './focus';
import { plural, plyName, whenText } from './format';
import { useGame } from './games';
import { invalidate } from './resource';
import { gradeOf } from './reviewModel';
import { navigate } from './route';
import { Blank, Btn, DockHead, Foot, Moves, Say, Skeleton, Turn, useDesk, Workspace } from './ui';
import { PracticeBoard, PracticeControls, shownMoveName, usePuzzleFeedback } from './usePracticeBoard';

/** The move of a review this puzzle was opened from. */
interface ReviewPlace {
  readonly game: string;
  readonly ply?: number;
}

/** A puzzle set on the same board as the coach, with the puzzle's own panel in the dock. */
export function SolveScreen({ set, from }: { readonly set: string; readonly from: ReviewPlace | null }) {
  const practice = usePractice();
  const { ask, send } = useAsk();
  const { state, setLoad, hydrated } = practice;
  const { activity } = state;
  const session = activity.kind === 'puzzle' && activity.session.set.id === set ? activity.session : null;
  const puzzle = session?.puzzle ?? null;
  const { feedback, setFeedback } = usePuzzleFeedback();
  usePuzzleClock(practice, true);
  useLineAutoplay(practice, true);

  // Opened from an address: the board may hold something else, or nothing yet.
  const open = practice.openSet;
  const suspended = state.suspended?.set.id === set;
  const wanted = hydrated && !session && !suspended && setLoad?.setId !== set;
  useEffect(() => {
    if (wanted) open(set);
  }, [wanted, open, set]);
  // The list shows how far each set has got.
  useEffect(() => () => invalidate('sets'), []);

  // The puzzle stays on the board beside the coach and goes with the question.
  const askCoach = () => {
    const last = puzzle?.wrongMoves.at(-1);
    if (last) send(`Why is ${formatLine(last.fen, [last])} not good here?`);
    else ask(puzzle && isFinished(puzzle) ? 'What should I take from this puzzle?' : 'What should I look at first in this position?');
  };
  const move = shownMoveName(state);
  return (
    <Workspace
      dockLabel="Puzzles"
      above={
        session ? (
          <>
            <b className="clip">{puzzle ? sourceOf(puzzle.puzzle) : session.set.title}</b>
            <small className="push nowrap">{puzzle ? (isFinished(puzzle) ? ENDED[puzzle.phase as keyof typeof ENDED] : (otherSide(puzzle.puzzle) ?? ratingOf(puzzle.puzzle))) : 'Finished'}</small>
          </>
        ) : (
          <small>{setLoad?.status === 'failed' ? '' : suspended ? 'Puzzle on hold' : 'Loading the puzzle'}</small>
        )
      }
      board={
        session || suspended ? <PracticeBoard setFeedback={setFeedback} /> : undefined
      }
      below={
        <>
          <div className="row">
            {session ? <Turn fen={shownFen(state)} /> : null}
            {move ? <small className="nowrap">{move}</small> : null}
          </div>
          <PracticeControls />
        </>
      }
    >
      <DockHead title="Puzzles">
        <Btn icon="arrow-left" onClick={() => navigate(from ? { view: 'review', ...from } : { view: 'puzzles' })}>
          {from ? 'Back to the review' : 'All sets'}
        </Btn>
      </DockHead>
      {session ? (
        puzzle ? (
          <PuzzlePanel puzzle={puzzle} session={session} from={from} feedback={feedback} setFeedback={setFeedback} askCoach={askCoach} />
        ) : (
          <SummaryPanel session={session} />
        )
      ) : (
        <div className="panel">
          {setLoad?.status === 'failed' ? (
            <Blank
              alert
              title={setLoad.missing ? 'This set is no longer available' : 'Couldn’t load this set'}
              detail={setLoad.missing ? 'Your other sets are in Puzzles.' : setLoad.message}
              action={
                setLoad.missing ? (
                  <Btn look="primary" icon="arrow-left" onClick={() => navigate({ view: 'puzzles' })}>All sets</Btn>
                ) : (
                  <Btn look="primary" icon="rotate-ccw" onClick={() => open(set)}>Try again</Btn>
                )
              }
            />
          ) : suspended ? (
            <Blank
              title="The coach used your board"
              detail="Your puzzle is kept where you left it."
              action={
                <>
                  <Btn look="primary" icon="arrow-left" onClick={practice.resumeSet}>Back to the puzzle</Btn>
                  <Btn look="outline" icon="message-circle" onClick={() => navigate({ view: 'coach' })}>See the coach</Btn>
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

/** Where the set stands, over the puzzle. */
function SetTitle({ session }: { readonly session: PuzzleSession }) {
  const total = session.set.puzzles.length;
  return (
    <div className="between set-title">
      <h2 className="clip" title={session.set.title}>
        {session.set.title}
      </h2>
      <small className="nowrap">{session.index < total ? `${session.index + 1} of ${total}` : 'Finished'}</small>
    </div>
  );
}

/** The dock has room for a row for each puzzle from this height, as in desktop.css. Below it a number has to do. */
const ROWS_FROM = 811;

/** Every puzzle of the set: where it is from and how it went. */
function SetSteps({ session }: { readonly session: PuzzleSession }) {
  const { openPuzzle } = usePractice();
  const rows = useDesk().height >= ROWS_FROM;
  const { puzzles } = session.set;
  return (
    <section className="group">
      {rows ? <h3>In this set</h3> : null}
      <div className={rows ? 'set-list' : 'steps'} role="group" aria-label={`${Object.keys(session.progress.results).length} of ${puzzles.length} done`}>
        {puzzles.map((one, index) => {
          const result = session.progress.results[one.id];
          const tone = result ? (result.result === 'solved' ? (result.firstTry ? 'first' : 'helped') : result.result) : index < session.index ? 'done' : 'open';
          const name = `Puzzle ${index + 1}, ${STEP[tone]}`;
          // A finished puzzle can be looked at again; it is not solved or counted twice.
          return (
            <button
              key={one.id}
              type="button"
              className={tone}
              aria-label={rows ? `${name}, ${sourceOf(one)}` : name}
              data-tip={rows ? undefined : name}
              aria-current={index === session.index ? 'step' : undefined}
              disabled={!result && index !== resumeIndex(session.set, session.progress)}
              onClick={() => openPuzzle(index)}
            >
              {rows ? (
                <>
                  <small>{index + 1}</small>
                  <span className="clip">{sourceOf(one)}</span>
                  <small className="push">{tone === 'open' ? ratingOf(one) : capital(STEP[tone])}</small>
                </>
              ) : (
                index + 1
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const ENDED = { solved: 'Solved', failed: 'Not solved', skipped: 'Skipped' } as const;
const STEP = { first: 'solved first try', helped: 'solved', failed: 'not solved', skipped: 'skipped', done: 'done before', open: 'to do' } as const;

// The label is "Library puzzle · rated 1197" or "From your game vs Alex": the rating has its own place here.
const sourceOf = (puzzle: Puzzle) => puzzleSourceLabel(puzzle).split(' · ')[0]!;
const ratingOf = (puzzle: Puzzle) => (puzzle.source === 'lichess' && puzzle.rating ? `Rated ${puzzle.rating}` : '');

/** Said before the first move when the puzzle is solved from the opponent's side of the player's own game. */
const otherSide = (puzzle: Puzzle) =>
  puzzle.flavour === 'refute_mine' ? `You are playing ${puzzle.orientation === 'white' ? 'White' : 'Black'}, your opponent in that game.` : null;

/** What is said about the puzzle now: what to do while it is on, and the explanation once it is over. */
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
      return { title: isFirstTry(state) ? 'Solved first try' : 'Solved', text: puzzle.explanation };
    case 'failed':
    case 'skipped':
      return { title: ENDED[state.phase], text: puzzle.explanation };
    case 'solving': {
      const [side, task] = puzzlePrompt(puzzle).split(/(?<=to move)\. /) as [string, string];
      const last = state.wrongMoves.at(-1);
      if (feedback?.kind === 'wrong') return { title: 'Try again', text: `${last ? `${last.san} is not the move.` : 'Not that one.'} ${task}` };
      if (state.hintSquare) return { title: 'A hint', text: `The piece on ${state.hintSquare} is the one to move.` };
      if (puzzle.kind === 'tactic' && state.ply > 0) return { title: 'Your move again', text: `They played ${state.played.at(-1)?.san ?? 'their move'}. Play the next move on the board.` };
      return {
        title: side,
        text: puzzle.lead_in && puzzle.fen_before_lead_in ? `After ${formatLine(puzzle.fen_before_lead_in, [puzzle.lead_in])}, ${task.charAt(0).toLowerCase()}${task.slice(1)}` : task,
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
  const help = counts.length > 0 ? <small className="counts">{capital(counts.join(', '))}</small> : null;
  const lastTry = state.wrongMoves.at(-1);
  return (
    <>
      <div className="panel">
        <SetTitle session={session} />
        <div className="task">
          {over ? (
            <>
              <Say title={note.title}>
                <p>{note.text}</p>
              </Say>
              <Answer puzzle={puzzle} session={session} />
            </>
          ) : (
            <div className="turn-card">
              <span>
                <PieceImage code={puzzle.orientation === 'white' ? 'wK' : 'bK'} size={48} />
              </span>
              <Say title={note.title}>
                <p>
                  <Moves>{note.text}</Moves>
                </p>
                {otherSide(puzzle) ? <small>{otherSide(puzzle)}</small> : null}
              </Say>
            </div>
          )}
          <div className="row acts">
            {over ? null : (
              <>
                <Btn
                  look="outline" icon="lightbulb"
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
                  look="outline" icon="eye"
                  disabled={!solving}
                  onClick={() => {
                    focusBoard();
                    props.setFeedback(null);
                    practice.puzzle({ type: 'reveal', now: Date.now() });
                  }}
                >
                  Solution
                </Btn>
              </>
            )}
            <Btn look="outline" icon="message-circle" disabled={state.phase === 'intro' || state.phase === 'replying'} onClick={props.askCoach}>
              {lastTry ? `Why not ${lastTry.san}?` : 'Ask the coach'}
            </Btn>
          </div>
        </div>
        <SetSteps session={session} />
      </div>
      {over ? (
        <Foot key="over">
          {help}
          {from && session.set.puzzles.length === 1 ? (
            <Btn look="primary" icon="arrow-left" onClick={() => navigate({ view: 'review', ...from })}>
              Back to the review
            </Btn>
          ) : (
            <Btn
              look="primary"
              icon="chevron-right"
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
        <Foot key="solving">
          {help}
          <Btn
            look="plain" icon="skip-forward" className="push"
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
        <section className="group">
          <h3>{title}</h3>
          <p>{moves}</p>
        </section>
      ) : null}
      {switched ? (
        <p>
          Here you play {puzzle.orientation === 'white' ? 'White' : 'Black'}. In the game you were {puzzle.orientation === 'white' ? 'Black' : 'White'}.
        </p>
      ) : null}
      {game ? (
        <section className="group">
          <div className="between">
            <div className="row">
              <h3>Your game</h3>
              <small>{whenText(game.ended_at)}</small>
            </div>
            <Btn className="small" icon="library" onClick={() => navigate({ view: 'review', game: game.id, ply: gamePly(puzzle) })}>
              Review it
            </Btn>
          </div>
          {canPlayOut ? (
            <Btn look="outline" icon={replaying ? 'arrow-left' : 'play'} onClick={() => dispatch({ type: 'replay', on: !replaying })}>{replaying ? 'Back to the position' : `See what ${puzzle.played!.san} runs into`}</Btn>
          ) : null}
          {replaying ? <PlayedOut game={game.id} ply={gamePly(puzzle)} done={session.replay! >= replayLine(session).length} /> : null}
        </section>
      ) : null}
    </>
  );
}

/** What the move from the game had cost, once the line that shows it has stopped. The words are the review's own. */
function PlayedOut({ game, ply, done }: { readonly game: string; readonly ply: number | undefined; readonly done: boolean }) {
  const { data, error } = useGame(game);
  const move = data?.moves[(ply ?? 0) - 1];
  const root = useRef<HTMLDivElement>(null);
  const said = done && move !== undefined;
  useEffect(() => {
    if (said) root.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [said]);
  return (
    <div ref={root} className="played-out">
      {said ? (
        <Say title={plyName(move.ply, move.san)} grade={gradeOf(move)} named quiet>
          <p>
            <Moves>{move.comment}</Moves>
          </p>
        </Say>
      ) : (
        <small>{!done ? 'Playing the line.' : error || data ? 'The review of this move could not be loaded.' : 'Reading the review.'}</small>
      )}
    </div>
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
      ['Solved after a mistake or with help', counts.solvedWithHelp],
      ['Not solved', counts.failed],
      ['Skipped', counts.skipped],
      ['Done before', here === 0 ? 0 : counts.earlier],
    ] as const
  ).filter(([, count]) => count > 0);
  return (
    <div className="panel">
      <SetTitle session={session} />
      <div className="task">
        <h2>Set complete</h2>
        <div className="big">
          {first} <span className="muted">of {of}</span>
        </div>
        <small>Solved first try</small>
      </div>
      {rows.length > 0 ? (
        <ul className="group">
          {rows.map(([label, count]) => (
            <li key={label} className="story between">
              <span>{label}</span>
              <b>{count}</b>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="row acts">
        <Btn
          look="primary"
          icon="message-circle"
          disabled={practice.chatBusy}
          onClick={() => {
            practice.tellCoach();
            navigate({ view: 'coach' });
          }}
        >
          Tell the coach
        </Btn>
        <Btn look="outline" icon="rotate-ccw" onClick={practice.playAgain}>Play it again</Btn>
      </div>
      <SetSteps session={session} />
    </div>
  );
}
