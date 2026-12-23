// The sheet: the talk of the thread on show, its moves, or a page of the library, and under all of them the one text box.
import { useState } from 'react';

import { askAgain, deleteThread, goBack, goTo, openLesson, openSet, renameThread, showEvent, showMoves, stepTo } from '../drive/actions';
import { useAiGame, useLesson, useMiss, useReview } from '../drive/data';
import { Icon } from '../Icon';
import { Library } from '../library/Library';
import { gradeOf, worthMarking, type Grade } from '../reviewModel';
import { ErrorBoundary } from '../shell/ErrorBoundary';
import { Rename } from '../shell/Rename';
import { shownFen } from '../store/line';
import type { Board, Thread } from '../store/model';
import { activeThread, boardOf } from '../store/threads';
import { choicesNow } from '../store/walk';
import { useWorkspace } from '../store/workspace';
import { Failed, IconBtn, MenuBtn, Skeleton } from '../ui';
import { Composer } from './Composer';
import { entriesOf, type Spot } from './messages';
import { toldOf } from './prompt';
import { Scoresheet } from './Scoresheet';
import { Talk, type Hands } from './Talk';
import { readWords } from './turns';

export interface Moves {
  /** They stand in place of the talk. */
  readonly on: boolean;
  readonly onToggle: () => void;
}

/** `two` has the moves in a column of their own. `moves` is null where there are none: on a page of the library. */
export function Coach({ title, two, moves }: { readonly title: string; readonly two: boolean; readonly moves: Moves | null }) {
  const space = useWorkspace();
  const thread = activeThread(space);
  const board = boardOf(thread);
  const { library } = space;
  const columns = two && library === null;
  return (
    <section className={`sheet${columns ? ' two' : ''}`} aria-label={library ? title : 'Coach'}>
      <Head key={library ?? thread.id} title={title} thread={thread} moves={columns ? null : moves} />
      <div className="middle">
        <ErrorBoundary key={library ?? thread.id}>
          {library ? (
            <div className="scroll" tabIndex={-1}>
              <Library view={library} />
            </div>
          ) : moves?.on && !columns ? (
            <div className="scroll" tabIndex={-1}>
              <Score board={board} />
            </div>
          ) : (
            <Conversation thread={thread} board={board} />
          )}
        </ErrorBoundary>
      </div>
      <Composer />
      {columns ? (
        <aside className="score" aria-label="Moves">
          <h2>Moves</h2>
          <div className="scroll" tabIndex={-1}>
            <Score board={board} />
          </div>
        </aside>
      ) : null}
    </section>
  );
}

function Head({ title, thread, moves }: { readonly title: string; readonly thread: Thread; readonly moves: Moves | null }) {
  const { library } = useWorkspace();
  const [renaming, setRenaming] = useState(false);
  return (
    <header>
      <div>
        {renaming ? (
          <Rename
            name={title}
            label="Name of this thread"
            onDone={(name) => {
              if (name !== null) renameThread(thread.id, name);
              setRenaming(false);
            }}
          />
        ) : (
          <h1 className="clip">{title}</h1>
        )}
      </div>
      {moves ? <IconBtn icon="list" label="Moves" on={moves.on} onClick={moves.onToggle} /> : null}
      {library ? null : (
        <MenuBtn
          title="Thread"
          label="More"
          className="ib"
          bare
          items={[
            { id: 'rename', label: 'Rename', run: () => setRenaming(true) },
            { id: 'delete', label: 'Delete', run: () => deleteThread(thread.id) },
          ]}
        >
          <Icon name="ellipsis" size={18} />
        </MenuBtn>
      )}
    </header>
  );
}

/** Whether what a row is about is on the board now. */
function isOnBoard(board: Board, spot: Spot): boolean {
  const { show, trial, subject, line, retry } = board;
  if (spot.kind === 'ply') return !show && !trial && retry === null && line.cursor === spot.ply && shownFen(board) === spot.fen;
  const { id } = spot.event;
  return show ? show.event === id : trial ? trial.find?.id === id : subject.kind === 'walk' && subject.walk?.board.id === id;
}

function put(board: Board, spot: Spot) {
  if (spot.kind === 'ply') goTo(spot.ply);
  // The step of the lesson lies under whatever is laid over it.
  else if (board.subject.kind === 'walk' && board.subject.walk?.board.id === spot.event.id) goBack();
  else showEvent(spot.event);
}

function Conversation({ thread, board }: { readonly thread: Thread; readonly board: Board }) {
  const told = toldOf(thread, board, { review: useReview(board).data, lesson: useLesson(board).data, ai: useAiGame(board).data, miss: useMiss(board).data });
  const { chat, words } = thread;
  if (words === 'failed') return <Failed onRetry={() => void readWords(thread.id)}>The words of this thread did not come.</Failed>;
  if (words !== 'here' && chat.items.length === 0 && chat.sessionId !== null) return <Skeleton label="Reading the talk" lines={4} />;
  const hands: Hands = {
    show: (spot) => put(board, spot),
    play: ({ start, moves }) => showMoves(start, moves, moves.length),
    openSet,
    openLesson,
    again: askAgain,
  };
  // The board on show first: a move without a number is most likely one of its own.
  const lines = [board, ...thread.boards.filter((one) => one !== board)].map(({ line }) => line);
  return <Talk key={thread.id} chat={chat} entries={entriesOf(chat.items, told)} choices={choicesNow(thread)} lines={lines} onBoard={(spot) => isOnBoard(board, spot)} hands={hands} />;
}

/** The moves of the board, with those tried from it under the move they left from. */
function Score({ board }: { readonly board: Board }) {
  const { data: review } = useReview(board);
  const { data: ai } = useAiGame(board);
  const { line, trial, retry } = board;
  const graded = review?.moves.map(gradeOf) ?? ai?.moves.map((move) => (move.label ? gradeOf({ label: move.label, mark: null }) : null)) ?? [];
  const grades: Record<number, Grade> = {};
  graded.forEach((grade, index) => {
    if (grade && worthMarking(grade)) grades[index + 1] = grade;
  });
  const branch = trial && trial.lead === 0 && trial.line.moves.length > 0 ? { from: retry === null ? line.cursor : retry - 1, moves: trial.line.moves } : null;
  return <Scoresheet line={line} at={branch ? trial!.line.cursor : line.cursor} branch={branch} grades={grades} onGo={goTo} onTried={stepTo} />;
}
