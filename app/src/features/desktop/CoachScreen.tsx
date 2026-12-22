import { Chess } from 'chess.js';
import { useMemo } from 'react';

import { ThemeContext, useTheme } from '@/theme/ThemeProvider';
import type { ReplyActions } from '@/features/chat/AssistantMessage';
import { ChatPane } from '@/features/chat/ChatPane';
import { useChat } from '@/features/chat/ChatProvider';
import { findSolved, shownFen, shownNote, START_FEN } from '@/features/practice/practiceModel';
import { usePractice } from '@/features/practice/PracticeProvider';
import { useArrowKeys, useLineAutoplay, usePuzzleClock } from '@/features/practice/practiceTimers';
import { formatLine } from '@/features/puzzle/moveText';

import { Mark, MARK_MASK } from './Brand';
import { navigate } from './route';
import { Blank, Btn, DockHead, Tag, Turn, useDesk, Workspace } from './ui';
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
  useArrowKeys(practice, visible);

  const { openEvent, openSet } = practice;
  const actions = useMemo<ReplyActions>(
    () => ({
      openBoardEvent: openEvent,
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

  const running = chat.state.turn.status !== 'idle';
  const move = shownMoveName(state);
  return (
    <Workspace
      dockLabel="Coach"
      above={<Above />}
      board={<PracticeBoard setFeedback={setFeedback} />}
      below={
        <>
          <div className="row">
            <Turn fen={shownFen(state)} />
            {move ? <b className="muted move-name">{move}</b> : null}
          </div>
          <PracticeControls />
        </>
      }
    >
      <DockHead title="Coach">
        <Btn look="link" disabled={running || chat.state.items.length === 0} onClick={chat.newChat}>
          New chat
        </Btn>
      </DockHead>
      <BoardNote />
      <div className="chat" style={{ ['--mark' as string]: MARK_MASK }}>
        <DockTheme>
          {/* The feed keeps 16 at each side; the dock's own inset is wider. */}
          <ChatPane width={at.dock - 2 * at.pad + 32} actions={actions} visible={visible} empty={<Welcome />} />
        </DockTheme>
      </div>
    </Workspace>
  );
}

/** The chat sits on the dock and not on the page, and his own messages are plain text. */
function DockTheme({ children }: { readonly children: React.ReactNode }) {
  const theme = useTheme();
  const value = useMemo(
    () => ({ ...theme, colors: { ...theme.colors, screen: theme.colors.card, card: theme.colors.cardAlt, userBubble: 'transparent' } }),
    [theme],
  );
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

/** Before the first message: what to ask, a question brought here from another screen, or why nothing can be asked. */
function Welcome() {
  const { connection, profile, refreshConnection, draft } = useChat();
  const { sendMessage, state: board } = usePractice();
  if (connection === 'checking' && !profile) return null;
  if (connection === 'unreachable') {
    return (
      <div className="welcome">
        <Blank
          alert
          title="Can’t reach the coach"
          detail="Check that Chess Coach is running, then try again."
          action={<Btn look="primary" onClick={refreshConnection}>Try again</Btn>}
        />
      </div>
    );
  }
  if (draft.trim() && board.activity.kind === 'free' && board.start !== START_FEN) {
    const side = board.start.split(' ')[1] === 'b' ? 'Black' : 'White';
    return (
      <div className="welcome">
        <Blank title="Ask about this position" detail={`${side} to move. Check your question before you send it.`} />
      </div>
    );
  }
  return (
    <div className="welcome">
      <Mark />
      <h2>What should we practise?</h2>
      <p>
        {profile ? `I’ve looked at ${profile.player.analysed_games} of your games. ` : ''}Ask about a move, or try one of these.
      </p>
      {(profile?.suggestions ?? []).map((suggestion) => (
        <Btn key={suggestion} look="link" onClick={() => sendMessage(suggestion)}>
          {suggestion}
        </Btn>
      ))}
    </div>
  );
}

function Above() {
  const practice = usePractice();
  const { state } = practice;
  const { activity } = state;
  if (activity.kind === 'puzzle') {
    const { session } = activity;
    const total = session.set.puzzles.length;
    return (
      <>
        <div className="row grow">
          <b className="stage-title clip">{session.set.title}</b>
          <Tag>{session.index < total ? `${session.index + 1} of ${total}` : 'Finished'}</Tag>
        </div>
        <Btn look="link" onClick={() => navigate({ view: 'solve', set: session.set.id })}>
          Back to the puzzle
        </Btn>
      </>
    );
  }
  const fen = shownFen(state);
  const over = new Chess(fen).isGameOver();
  const playOn = (
    <Btn
      look="plain"
      disabled={over}
      onClick={() => navigate({ view: 'play', fen })}
      title={over ? 'The game is over in this position' : 'Play on from this position against Stockfish'}
    >
      Play on
    </Btn>
  );
  if (activity.kind === 'free') {
    return (
      <>
        <div className="row grow">
          <b className="stage-title">{state.start === START_FEN ? 'Your board' : 'Position on your board'}</b>
        </div>
        {fen === START_FEN ? null : playOn}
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
      <div className="controls">
        {activity.kind === 'find_move' ? null : playOn}
        <Btn look="plain" onClick={practice.clear}>
          Clear board
        </Btn>
      </div>
    </>
  );
}

/** "Move 50, Black to play" for the position a line starts from. */
function startName(fen: string): string {
  const [, turn, , , , number] = fen.split(' ');
  return `move ${number ?? 1}, ${turn === 'b' ? 'Black' : 'White'} to play`;
}

/** What the board has to say, above the conversation: a line's note, a verdict on his answer, or the way back to a set. */
function BoardNote() {
  const practice = usePractice();
  const { state } = practice;
  const { activity, suspended } = state;
  const notes: React.ReactNode[] = [];
  if (activity.kind === 'line') {
    const note = shownNote(state);
    if (note) notes.push(<p key="note">{note}</p>);
    else if (state.autoplay) notes.push(<p key="note" className="muted">Playing the line.</p>);
    else if (state.cursor === 0) notes.push(<p key="note" className="muted">Step through the line, or play a different move to see what happens.</p>);
  }
  if (activity.kind === 'find_move') {
    const last = activity.tries.at(-1);
    if (last) {
      const move = formatLine(activity.event.fen, [last]);
      notes.push(
        <div key="find" className="between">
          <b className={last.correct ? 'good' : 'bad'}>{last.correct ? `${move} is right.` : `${move} is not it.`}</b>
          {findSolved(state) ? null : (
            <Btn onClick={() => practice.dispatch({ type: 'reset' })}>
              Try again
            </Btn>
          )}
        </div>,
      );
    } else notes.push(<p key="find" className="muted">Play your answer on the board. The coach sees it at once.</p>);
  }
  if (suspended) {
    const total = suspended.set.puzzles.length;
    notes.push(
      <Btn
        key="set"
        look="link"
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
