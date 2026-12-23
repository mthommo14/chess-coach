import { Chess } from 'chess.js';
import { useEffect, useMemo, useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { GameReview } from '@/api/types';
import type { ReplyActions } from '@/features/chat/AssistantMessage';
import { ChatPane } from '@/features/chat/ChatPane';
import type { UserItem } from '@/features/chat/chatReducer';
import { useChat } from '@/features/chat/ChatProvider';
import { START_AGAIN } from '@/features/chat/turnError';
import type { ComposerProps } from '@/features/chat/Composer';
import { aboutBoard, atPoint, findSolved, isOnBoard, placeName, shownFen, shownNote, START_FEN } from '@/features/practice/practiceModel';
import { usePractice } from '@/features/practice/PracticeProvider';
import { useLineAutoplay, usePuzzleClock } from '@/features/practice/practiceTimers';
import { formatLine } from '@/features/puzzle/moveText';
import type { PuzzleState } from '@/features/puzzle/puzzleMachine';

import { BoardCard } from './BoardCard';
import { CoachStart, useStart, type Answer, type Question } from './CoachStart';
import { DeskComposer } from './DeskComposer';
import { focusBoard, focusComposer } from './focus';
import { isIdea, type Idea } from './idea';
import { material } from './material';
import { Player } from './Player';
import { besideBest, gradeOf } from './reviewModel';
import { navigate } from './route';
import { chatSubject, newSubject } from './subject';
import { Blank, Btn, DockHead, Notice, Skeleton, Turn, useDesk, Workspace } from './ui';
import { PracticeBoard, PracticeControls, shownMoveName, usePuzzleFeedback } from './usePracticeBoard';

/** The board the coach shares, beside the conversation. Stays mounted while other screens show. */
export function CoachScreen({ visible }: { readonly visible: boolean }) {
  const practice = usePractice();
  const chat = useChat();
  const at = useDesk();
  const { state } = practice;
  const { setFeedback } = usePuzzleFeedback();
  usePuzzleClock(practice, visible);
  useLineAutoplay(practice, visible);

  const { openEvent, openSet } = practice;
  const actions = useMemo<ReplyActions>(
    () => ({
      openBoardEvent: openEvent,
      renderBoard: (event) => <BoardCard event={event} />,
      openSet: (set, restart) => {
        openSet(set.id, { restart });
        navigate({ view: 'solve', set: set.id });
      },
      openSetById: (set) => {
        openSet(set);
        navigate({ view: 'solve', set });
      },
      openLesson: (lesson) => navigate({ view: 'lesson', lesson: lesson.id }),
    }),
    [openEvent, openSet],
  );

  // A question written on another screen is what the player came with, so nothing is put in its way.
  const [was, setWas] = useState(visible);
  const [brought, setBrought] = useState(false);
  if (visible !== was) {
    setWas(visible);
    setBrought(visible && chat.draft.trim() !== '');
  }
  const asking = brought && chat.draft.trim() !== '';
  // Nothing said and nothing on the board: the coach opens with a moment of a recent game.
  const { activity } = state;
  const own = activity.kind === 'free' && isIdea(activity.id);
  const [cleared, setCleared] = useState(false);
  const blank = activity.kind === 'free' && !cleared && state.start === START_FEN && state.moves.length === 0;
  const quiet = practice.hydrated && chat.hydrated && chat.state.items.length === 0 && chat.connection !== 'unreachable' && !asking;
  const start = useStart(visible && (own || (quiet && blank)));
  const { idea } = start;
  const question = useAnswer(quiet && own && activity.id === idea?.id ? idea : null, start.review);
  // Moves left from the last visit have no verdict beside them, so the question is asked afresh.
  const place = quiet && idea !== null && (activity.id !== idea.id ? blank || (own && state.moves.length === 0) : question.stale);
  const { openPosition } = practice;
  useEffect(() => {
    if (place && idea) openPosition(idea.fen, idea.orientation, { id: idea.id, label: idea.label });
  }, [place, idea, openPosition]);
  const shown = own && activity.id === idea?.id ? start.review : null;
  const waiting = !practice.hydrated || (quiet && blank && (start.loading || place));

  const running = chat.state.turn.status !== 'idle';
  const move = shownMoveName(state);
  const fen = shownFen(state);
  const upright = shown?.color === state.orientation;
  const { items } = chat.state;
  const above = (item: UserItem) => {
    const subject = newSubject(items, item);
    return subject ? (
      <small className="about-line">
        About <span title={subject}>{subject.replace(/^(?:Move|Puzzle|After|Your) /, (word) => word.toLowerCase())}</span>
      </small>
    ) : null;
  };
  return (
    <Workspace
      dockLabel="Coach"
      above={
        waiting ? (
          <Skeleton lines={1} width="180px" />
        ) : (
          <Above
            player={shown ? <Side review={shown} mine={!upright} fen={fen} /> : null}
            onClear={() => {
              focusBoard();
              practice.clear();
              setCleared(true);
            }}
          />
        )
      }
      board={
        waiting ? undefined : (
          <PracticeBoard setFeedback={setFeedback} cameFrom={shown ? idea!.lastMove : null} grade={shown ? question.grade : null} onPlay={question.onPlay} />
        )
      }
      below={
        <>
          {shown ? (
            <Side review={shown} mine={upright} fen={fen} />
          ) : waiting ? null : (
            <div className="row">
              <Turn fen={fen} />
              {move ? <small className="nowrap">{move}</small> : null}
            </div>
          )}
          <PracticeControls on={visible} />
        </>
      }
    >
      <DockHead title="Coach">
        <Btn
          icon="square-pen"
          disabled={running || items.length === 0}
          onClick={() => {
            chat.newChat();
            focusComposer();
            setCleared(false);
          }}
        >
          New chat
        </Btn>
      </DockHead>
      <BoardNote />
      <div className="chat">
        {/* The feed keeps 16 at each side; the dock's own inset is wider. */}
        <ChatPane
          width={at.dock - 2 * at.pad + 32}
          actions={actions}
          visible={visible}
          empty={<Welcome asking={asking} question={{ ...question, start, shown: shown !== null }} />}
          above={above}
          // The board goes with every message.
          placeholder={waiting || fen === START_FEN ? undefined : 'Ask about this position'}
          composer={deskComposer}
        />
      </div>
    </Workspace>
  );
}

/** One side of the game the position is from. */
function Side({ review, mine, fen }: { readonly review: GameReview; readonly mine: boolean; readonly fen: string }) {
  const color = mine === (review.color === 'white') ? 'white' : 'black';
  return <Player name={mine ? review.player : review.opponent} rating={mine ? review.rating : review.opponent_rating} color={color} taken={material(fen)[color]} />;
}

const deskComposer = (props: ComposerProps) => <DeskComposer {...props} />;

/** The answer to "What would you play instead?": a move from the idea's position is judged, and what is played after it is free. */
function useAnswer(idea: Idea | null, review: GameReview | null) {
  const bestUci = review?.moves[(idea?.askPly ?? 0) - 1]?.best_line[0]?.uci ?? null;
  const { state, dispatch, move } = usePractice();
  const [kept, setKept] = useState<(Answer & { readonly idea: string }) | null>(null);
  const [best, setBest] = useState(false);
  const first = state.moves[0]?.uci ?? null;
  // An answer belongs to its move: with another one on the board, or none, the question stands again.
  const answer = idea && kept?.idea === idea.id && kept.uci === first ? kept : null;
  const showing = idea !== null && best && first !== null && first === bestUci;

  const check = (uci: string) => {
    if (!idea || idea.askPly === null || !review) return;
    const { askPly } = idea;
    const mine = { idea: idea.id, uci, status: 'checking', tried: null, problem: null } as const;
    setKept(mine);
    const settle = (end: Partial<Answer>) => setKept((now) => (now === mine ? { ...mine, ...end } : now));
    api.tryMove(idea.game, askPly, uci).then(
      (tried) => settle({ status: 'judged', tried: besideBest(review.moves, askPly, tried) }),
      (failed: unknown) => settle({ status: 'failed', problem: failed instanceof ApiError ? failed.message : 'That move could not be checked.' }),
    );
  };
  const again = () => {
    focusBoard();
    setBest(false);
    dispatch({ type: 'reset' });
  };
  return {
    answer,
    best: showing,
    grade: state.cursor !== 1 ? null : showing ? ('best' as const) : answer?.tried ? gradeOf(answer.tried) : null,
    stale: idea !== null && idea.askPly !== null && first !== null && !answer && !showing,
    onPlay: (uci: string) => {
      if (!idea || state.cursor !== 0 || (uci === answer?.uci && answer.status !== 'failed')) return;
      setBest(false);
      check(uci);
    },
    onRetry: again,
    onCheckAgain: () => {
      focusBoard();
      if (answer) check(answer.uci);
    },
    onShowBest: () => {
      if (!bestUci) return;
      focusBoard();
      setBest(true);
      dispatch({ type: 'reset' });
      move(bestUci);
    },
  };
}

/** Before the first message: a question brought here from another screen, where to start, or why nothing can be asked. */
function Welcome({ asking, question }: { readonly asking: boolean; readonly question: Question }) {
  const { connection, refreshConnection } = useChat();
  const { state: board, hydrated } = usePractice();
  if (connection === 'unreachable') {
    return (
      <Blank
        alert
        title="Can’t reach the coach"
        detail={`ChessBrain is not answering. ${START_AGAIN}, then try again.`}
        action={<Btn look="primary" icon="rotate-ccw" onClick={refreshConnection}>Try again</Btn>}
      />
    );
  }
  if (!hydrated) return null;
  if (asking) {
    const about = aboutBoard(board);
    return <Blank title="Ready to ask" detail={`${about ? `${about.replace(/\.$/, '')}. ` : ''}Check your question below, then send it.`} />;
  }
  return <CoachStart {...question} />;
}

/** What is on the board, and what can be done with it. `player` stands in for the title when the position is from a game. */
function Above({ player, onClear }: { readonly player: React.ReactNode; readonly onClear: () => void }) {
  const practice = usePractice();
  const { state } = practice;
  const { activity } = state;
  if (activity.kind === 'puzzle') {
    const { session } = activity;
    const total = session.set.puzzles.length;
    return (
      <>
        <div className="row grow">
          <b className="clip">{session.set.title}</b>
          <small className="nowrap">{session.index < total ? `${session.index + 1} of ${total}` : 'Finished'}</small>
        </div>
        <Btn icon="arrow-left" onClick={() => navigate({ view: 'solve', set: session.set.id })}>
          Back to the puzzle
        </Btn>
      </>
    );
  }
  const fen = shownFen(state);
  const over = new Chess(fen).isGameOver();
  const playOn = (
    <Btn
      icon="gamepad-2"
      disabled={over}
      onClick={() => navigate({ view: 'play', fen })}
      tip={over ? 'The game is over in this position' : 'Play on from this position against Stockfish'}
    >
      Play on
    </Btn>
  );
  const clear = (
    <Btn icon="rotate-ccw" onClick={onClear}>
      Clear board
    </Btn>
  );
  if (activity.kind === 'free') {
    return (
      <>
        {player ?? (
          <b className="grow clip" title={activity.label}>
            {activity.label ?? placeName(state.start) ?? 'Your board'}
          </b>
        )}
        <div className="tools">
          {fen === START_FEN ? null : playOn}
          {state.start === START_FEN ? null : clear}
        </div>
      </>
    );
  }
  const side = activity.event.fen.split(' ')[1] === 'b' ? 'Black' : 'White';
  return (
    <>
      <div className="grow caption">
        {activity.kind === 'find_move' ? (
          <>
            <b className="clip">{`${side} to move. ${activity.event.prompt ?? ''}`}</b>
            <small className="clip">{activity.event.caption}</small>
          </>
        ) : activity.kind === 'line' && state.cursor > 0 ? (
          <>
            <b className="clip">{activity.event.caption}</b>
            <small className="clip">The line starts from {startName(activity.event.fen)}</small>
          </>
        ) : (
          <b className="clamp-2">{activity.event.caption}</b>
        )}
      </div>
      <div className="tools">
        {activity.kind === 'find_move' ? null : playOn}
        {clear}
      </div>
    </>
  );
}

/** "Move 50, Black to play" for the position a line starts from. */
function startName(fen: string): string {
  const [, turn, , , , number] = fen.split(' ');
  return `move ${number ?? 1}, ${turn === 'b' ? 'Black' : 'White'} to play`;
}

/** Whether the last move played in a puzzle was right, for a player who plays on beside the coach. */
function puzzleWord(puzzle: PuzzleState): { readonly right: boolean; readonly title: string; readonly text: string } | null {
  if (puzzle.phase === 'solved') return { right: true, title: 'Correct.', text: 'That solves the puzzle.' };
  if (puzzle.phase === 'replying') return { right: true, title: 'Correct.', text: '' };
  if (puzzle.phase !== 'solving') return null;
  const wrong = puzzle.wrongMoves.at(-1);
  if (wrong?.fen === puzzle.fen) return { right: false, title: `${formatLine(wrong.fen, [wrong])} is not it.`, text: 'Try another move.' };
  if (puzzle.puzzle.kind === 'tactic' && puzzle.ply > 0) return { right: true, title: 'Correct.', text: `They played ${puzzle.played.at(-1)?.san ?? 'their move'}. Find your next move.` };
  return null;
}

/** What the board has to say, above the conversation: what an older answer was about, a line's note, a verdict on the player's answer, or the way back to a set. */
function BoardNote() {
  const practice = usePractice();
  const { state: chat } = useChat();
  const { state, dispatch } = practice;
  const { activity, suspended } = state;
  const notes: React.ReactNode[] = [];
  const subject = practice.hydrated ? chatSubject(chat.items) : null;
  if (subject && !isOnBoard(state, subject)) {
    const putBack = () => {
      focusBoard();
      if (subject.event) practice.openEvent(subject.event);
      else if (subject.puzzleId !== null && suspended?.puzzle?.puzzle.id === subject.puzzleId) practice.resumeSet();
      else practice.openPosition(subject.fen, subject.orientation, { label: subject.name });
    };
    notes.push(
      <Notice key="moved" action={<Btn look="outline" className="small" onClick={putBack}>Put it back</Btn>}>
        <small>The last answer is about another position</small>
        <span className="clip" title={subject.name}>
          {subject.name}
        </span>
      </Notice>,
    );
  }
  if (activity.kind === 'line') {
    const note = shownNote(state);
    if (note) notes.push(<p key="note">{note}</p>);
    if (atPoint(state)) {
      const left = state.moves.length - state.cursor;
      notes.push(
        <div key="rest" className="between">
          <small>{`${left} more ${left === 1 ? 'move' : 'moves'} in this line`}</small>
          <Btn
            className="small"
            icon="chevron-right"
            onClick={() => {
              focusBoard();
              dispatch({ type: 'step', delta: 1 });
            }}
          >
            Step on
          </Btn>
        </div>,
      );
    } else if (!note && state.autoplay) notes.push(<small key="note">Playing the line.</small>);
    else if (!note && state.cursor === 0) notes.push(<small key="note">Step through the line, or play a different move to see what happens.</small>);
  }
  if (activity.kind === 'find_move') {
    const last = activity.tries.at(-1);
    if (last) {
      const move = formatLine(activity.event.fen, [last]);
      notes.push(
        <div key="find" className="between">
          <b className={last.correct ? 'grade-name best' : 'grade-name blunder'}>{last.correct ? `${move} is right.` : `${move} is not it.`}</b>
          {findSolved(state) ? null : (
            <Btn
              className="small"
              icon="rotate-ccw"
              onClick={() => {
                focusBoard();
                dispatch({ type: 'reset' });
              }}
            >
              Try again
            </Btn>
          )}
        </div>,
      );
    } else notes.push(<small key="find">Play your answer on the board. The coach sees it at once.</small>);
  }
  const puzzle = activity.kind === 'puzzle' ? activity.session.puzzle : null;
  const word = puzzle && puzzleWord(puzzle);
  if (word)
    notes.push(
      <span key="puzzle" role="status">
        <b className={`grade-name ${word.right ? 'best' : 'blunder'}`}>{word.title}</b> {word.text}
      </span>,
    );
  if (suspended) {
    const total = suspended.set.puzzles.length;
    notes.push(
      <Btn
        key="set"
        className="small back-to-set"
        icon="arrow-left"
        onClick={() => {
          practice.resumeSet();
          navigate({ view: 'solve', set: suspended.set.id });
        }}
      >
        {`Back to ${suspended.set.title}, ${Math.min(suspended.index + 1, total)} of ${total}`}
      </Btn>,
    );
  }
  return notes.length > 0 ? <div className="board-note">{notes}</div> : null;
}
