// The sheet: the talk of the thread on show, its moves, or a page of the library, and under all of them the one text box.
import { useState } from 'react';

import { useAppearance, wornColor } from '../appearance';
import { askAgain, deleteThread, goBack, goTo, hear, openLesson, openPuzzleAt, openSet, renameThread, showBoard, showEvent, showMoves, stepTo } from '../drive/actions';
import { useAiGame, useReview } from '../drive/data';
import { Icon } from '../Icon';
import { Library } from '../library/Library';
import { gradeOf, worthMarking, type Grade } from '../reviewModel';
import { ErrorBoundary } from '../shell/ErrorBoundary';
import { Rename } from '../shell/Rename';
import { Toaster } from '../shell/Toaster';
import { shownFen } from '../store/line';
import type { Board, Thread } from '../store/model';
import { sessionOf } from '../store/subjects';
import { activeThread, boardOf, isUntouched } from '../store/threads';
import { choicesNow } from '../store/walk';
import { useWorkspace } from '../store/workspace';
import { copyGame, copyPosition, savePicture } from '../take/away';
import { hasGame } from '../take/take';
import { Failed, IconBtn, MenuBtn, Skeleton } from '../ui';
import { Composer } from './Composer';
import { useKnown, useWaits } from './known';
import { Pull } from './Pull';
import { entriesOf, type Spot } from './messages';
import { Scoresheet } from './Scoresheet';
import { Start } from './Start';
import { Talk, type Hands } from './Talk';
import { kindOf, standsOf, toldBoard, toldOf } from './told';
import { readWords } from './turns';

export interface Moves {
  /** They stand in place of the talk. */
  readonly on: boolean;
  readonly onToggle: () => void;
}

export interface Raised {
  /** It covers the board. */
  readonly up: boolean;
  readonly onUp: (up: boolean) => void;
}

/**
 * `two` has the moves in a column of their own. `moves` is null where there are none: on a page of the library. `raised`
 * is null where the sheet is beside the board.
 */
export function Coach({ title, two, moves, raised }: { readonly title: string; readonly two: boolean; readonly moves: Moves | null; readonly raised: Raised | null }) {
  const space = useWorkspace();
  const thread = activeThread(space);
  const board = boardOf(thread);
  const { library } = space;
  const columns = two && library === null;
  const inPlace = moves?.on === true && !columns;
  return (
    <section className={`sheet${columns ? ' two' : ''}`} aria-label={library ? title : 'Coach'} data-up={raised?.up || undefined}>
      {raised ? <Pull {...raised} label={library ? 'More of the page' : inPlace ? 'More of the moves' : 'More of the talk'} /> : null}
      <Head key={library ?? thread.id} title={title} thread={library ? null : thread} moves={columns ? null : moves} />
      <div className="middle">
        <ErrorBoundary key={library ?? thread.id}>
          {library ? (
            <div className="scroll" tabIndex={-1}>
              <Library view={library} />
            </div>
          ) : inPlace ? (
            <div className="scroll" tabIndex={-1}>
              <Score board={board} />
            </div>
          ) : (
            <Conversation thread={thread} />
          )}
        </ErrorBoundary>
      </div>
      <Toaster />
      <Composer talk={!inPlace} phone={raised !== null} />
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

/** `thread` is null on a page of the library, which has no name to change. */
function Head({ title, thread, moves }: { readonly title: string; readonly thread: Thread | null; readonly moves: Moves | null }) {
  const [renaming, setRenaming] = useState(false);
  const kind = thread && kindOf(toldBoard(thread));
  return (
    <header>
      <div>
        {renaming && thread ? (
          <Rename
            name={title}
            label="Name of this thread"
            onDone={(name) => {
              if (name !== null) renameThread(thread.id, name);
              setRenaming(false);
            }}
          />
        ) : (
          <>
            {/* A page of the library has a heading of its own right below. */}
            <h1 className="clip" role={thread ? undefined : 'presentation'}>{title}</h1>
            {kind ? <small className="clip">{kind}</small> : null}
          </>
        )}
      </div>
      {moves ? <IconBtn icon="list" label="Moves" on={moves.on} onClick={moves.onToggle} /> : null}
      {thread ? (
        <MenuBtn
          title="Thread"
          label="More"
          className="ib"
          bare
          items={[
            { id: 'rename', label: 'Rename', run: () => setRenaming(true) },
            ...(hasGame(boardOf(thread)) ? [{ id: 'copy-game', label: 'Copy the game', run: copyGame }] : []),
            { id: 'copy-position', label: 'Copy the position', run: copyPosition },
            { id: 'picture', label: 'Save a picture of the board', run: () => void savePicture() },
            { id: 'delete', label: 'Delete', run: () => deleteThread(thread.id) },
          ]}
        >
          <Icon name="ellipsis" size={18} />
        </MenuBtn>
      ) : null}
    </header>
  );
}

const lessonStep = ({ subject }: Board) => (subject.kind === 'walk' ? (subject.walk?.board.id ?? null) : null);

/** Whether what a row is about is on the board now. `about` is the board the rows speak of, and `board` the one on show. */
function isOnBoard(board: Board, about: Board, spot: Spot): boolean {
  const { show, trial, line, retry } = board;
  if (spot.kind === 'event') return show ? show.event === spot.event.id : trial ? trial.find?.id === spot.event.id : lessonStep(board) === spot.event.id;
  if (board !== about || show || trial || retry !== null) return false;
  const session = sessionOf(board);
  return session ? session.index === spot.ply : line.cursor === spot.ply && shownFen(board) === spot.fen;
}

/** Puts what a row is about on the board, on the one of the thread that it belongs to. */
function put(thread: Thread, about: Board, spot: Spot) {
  if (spot.kind === 'event') {
    const lesson = thread.boards.find((board) => lessonStep(board) === spot.event.id);
    if (!lesson) return showEvent(spot.event);
    showBoard(lesson.id);
    // The step of the lesson lies under whatever is laid over it.
    return goBack();
  }
  showBoard(about.id);
  if (sessionOf(about)) openPuzzleAt(spot.ply);
  else goTo(spot.ply);
}

function Conversation({ thread }: { readonly thread: Thread }) {
  const { chat, words, boards } = thread;
  const color = wornColor(useAppearance(), thread.color);
  const board = boardOf(thread);
  const about = toldBoard(thread);
  const known = useKnown(about);
  const waits = useWaits(about);
  // What is being typed takes nothing away.
  if (isUntouched({ ...thread, name: null, draft: '' })) return <div className="scroll" tabIndex={-1}><Start color={color} /></div>;
  if (words === 'failed') return <div className="scroll"><div className="talk"><Failed onRetry={() => void readWords(thread.id)}>The words of this thread did not come.</Failed></div></div>;
  if (words !== 'here' && chat.items.length === 0 && chat.sessionId !== null) return <div className="scroll"><div className="talk"><Skeleton label="Reading the talk" lines={4} /></div></div>;
  const hands: Hands = {
    show: (spot) => put(thread, about, spot),
    play: ({ start, moves }) => showMoves(start, moves, moves.length),
    openSet,
    openLesson,
    again: askAgain,
    hear,
  };
  // The board on show first: a move without a number is most likely one of its own.
  const lines = [board, ...boards.filter((one) => one !== board)].map(({ line }) => line);
  const stands = standsOf(about, known);
  const entries = entriesOf(chat.items, toldOf(about, known, chat.items), stands);
  if (entries.length === 0 && waits) return <div className="scroll"><div className="talk"><Skeleton label="Looking at it" /></div></div>;
  return <Talk key={thread.id} chat={chat} read={words === 'here'} entries={entries} choices={choicesNow(thread)} answers={stands && (stands.tried || about.trial) ? stands.parts.join('\n') : null} lines={lines} onBoard={(spot) => isOnBoard(board, about, spot)} hands={hands} />;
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
  const branch = trial && trial.lead === 0 && trial.line.moves.length > 0 ? { from: retry === null ? line.cursor : retry - 1, start: trial.line.start, moves: trial.line.moves } : null;
  return <Scoresheet line={line} at={branch ? trial!.line.cursor : line.cursor} branch={branch} grades={grades} onGo={goTo} onTried={stepTo} />;
}
