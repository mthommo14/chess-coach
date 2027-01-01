// The coach's sheet: the talk of the thread that is open, and the text box at its foot. On a table it is carried by its head.
// On a phone it lies under the board and is pulled up over it, and has the moves too, where they have no sheet of their own.
import { Fragment, useState } from 'react';

import { useAppearance, wornColor } from '../appearance';
import { isFinger, setPen } from '../board/pen';
import { askAgain, deleteThread, goBack, goTo, hear, openLesson, openPuzzleAt, openSet, renameThread, showBoard, showEvent, showEventAt, showMoves } from '../drive/actions';
import { useReview } from '../drive/data';
import type { Hold, SideOf } from '../geometry';
import { Icon } from '../Icon';
import { ErrorBoundary } from '../shell/ErrorBoundary';
import { Rename } from '../shell/Rename';
import { wholesOf } from '../shell/pillWords';
import { SheetHead } from '../shell/table/SheetHead';
import { Toaster } from '../shell/Toaster';
import { useSays } from '../shell/useSays';
import { shownFen } from '../store/line';
import type { Board, Thread } from '../store/model';
import { usePick } from '../store/pick';
import { isUnsolved, sessionOf } from '../store/subjects';
import { activeThread, boardOf, isUntouched } from '../store/threads';
import { chatHere, choicesNow } from '../store/walk';
import { useThread, workspace } from '../store/workspace';
import { alongOf } from '../take/away';
import { Failed, MenuBtn, Notation, Skeleton } from '../ui';
import { sayWrong, wrongOn } from '../wrong';
import { Composer } from './Composer';
import { boardLines } from './context';
import { useKnown, useWaits } from './known';
import { entriesOf, untilSolved, type Spot } from './messages';
import { pointIn } from './printed';
import { Pull } from './Pull';
import { sheetInHand, usePulledWords } from './pulled';
import { Scoresheet } from './Scoresheet';
import { Start } from './Start';
import { Talk, type Hands } from './Talk';
import { kindOf, standsOf, toldBoard, toldOf } from './told';
import { readWords } from './turns';

/** How the sheet lies there. */
export interface Lies {
  readonly hold: Hold;
  /** The side of the window that it is on, on a table. */
  readonly side: SideOf;
  /** It is over the edge of the window, or under a page. */
  readonly away: boolean;
  /** On a phone: it is pulled up, and the board is small over it. */
  readonly up: boolean;
  readonly onUp: (up: boolean) => void;
  /** The keyboard of a phone is open. */
  readonly typing: boolean;
  /** The moves lie there by themselves. */
  readonly scored: boolean;
  /** On a phone: the moves stand here, in place of the talk. */
  readonly moves: boolean;
  readonly onMoves: (moves: boolean) => void;
}

export function Coach({ title, lies }: { readonly title: string; readonly lies: Lies }) {
  const thread = useThread();
  const covered = usePick((space) => space.library !== null);
  /** The thread whose name is being changed. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const { hold, side, away, up, onUp, typing, scored, moves, onMoves } = lies;
  const phone = hold !== 'table';
  const hands = usePulledWords(up, onUp);
  const more = <More key={thread.id} thread={thread} phone={phone} onRename={() => setRenaming(thread.id)} />;
  const name = renaming === thread.id ? (
    <Rename
      name={title}
      label="Name of this thread"
      onDone={(name, byKey) => {
        if (name !== null) renameThread(thread.id, name);
        // To where it was begun.
        if (byKey) document.querySelector<HTMLElement>('[data-sheet="talk"] [aria-label="More"]')?.focus({ preventScroll: true });
        setRenaming(null);
      }}
    />
  ) : null;
  const phoneHead = (
    <div className="tabs">
      {name ?? (
        <>
          <h1 className={scored ? 'clip' : 'sr-only'}>{title}</h1>
          {scored ? null : <Tabs moves={moves} onMoves={onMoves} />}
          <Aside />
        </>
      )}
      {more}
    </div>
  );
  return (
    <section ref={sheetInHand} className="sheet" data-sheet="talk" data-ground="paper" aria-label="Coach" data-hold={hold} data-up={up || undefined} inert={away || covered} {...hands}>
      {hold === 'phone' ? (
        <Pull up={up} onUp={onUp} label={moves ? 'More of the moves' : 'More of the talk'}>
          {phoneHead}
        </Pull>
      ) : phone ? (
        <header className="pull-head">{phoneHead}</header>
      ) : (
        <SheetHead of="talk" side={side} title={name ?? <Title thread={thread} title={title} />}>
          {more}
        </SheetHead>
      )}
      <div className="middle">
        <ErrorBoundary key={`${thread.id} ${moves}`}>
          {moves ? <Scoresheet /> : <Conversation thread={thread} phone={phone} />}
        </ErrorBoundary>
      </div>
      {typing ? <Toaster /> : null}
      {covered ? null : <Composer talk={!moves} phone={phone} />}
    </section>
  );
}

function Title({ thread, title }: { readonly thread: Thread; readonly title: string }) {
  const kind = kindOf(toldBoard(thread));
  return (
    <>
      <h1 className="clip">{title}</h1>
      {kind ? <small className="clip">{kind}</small> : null}
    </>
  );
}

export function More({ thread, phone, onRename }: { readonly thread: Thread; readonly phone: boolean; readonly onRename: () => void }) {
  const board = boardOf(thread);
  const wrong = wrongOn(board, useReview(board).data);
  return (
    <MenuBtn
      title="Thread"
      label="More"
      className="ib"
      bare
      items={[
        // The bar of a phone is often full, as in every puzzle, and has no pencil then.
        ...(phone && isFinger() ? [{ id: 'draw', label: 'Draw on the board', run: () => setPen(true) }] : []),
        { id: 'rename', label: 'Rename', run: onRename },
        ...alongOf(board),
        ...(wrong ? [{ id: 'wrong', label: wrong.move ? 'This label is wrong' : 'This puzzle is wrong', more: wrong.move ? <><Notation san={wrong.move} />: {wrong.name}</> : undefined, run: () => sayWrong(wrong) }] : []),
        { id: 'delete', label: 'Delete', run: () => deleteThread(thread.id) },
      ]}
    >
      <Icon name="ellipsis" size={18} />
    </MenuBtn>
  );
}

/** What a phone has in its one sheet. */
function Tabs({ moves, onMoves }: { readonly moves: boolean; readonly onMoves: (moves: boolean) => void }) {
  const tab = (label: string, on: boolean, press: () => void) => (
    <button type="button" className={`tab${on ? ' on' : ''}`} aria-pressed={on} onClick={press}>{label}</button>
  );
  return (
    <div className="two-tabs" role="group" aria-label="The sheet">
      {tab('Coach', !moves, () => onMoves(false))}
      {tab('Moves', moves, () => onMoves(true))}
    </div>
  );
}

/**
 * How the board stands. The pill of a phone has only room for a move, and for what goes away again. A sentence that has no
 * room is left out as a whole: "Your move." and not "Your move. Find the...".
 */
function Aside() {
  const { words } = useSays(true);
  return <span className="says">{words.kind === 'words' ? wholesOf(words.text).map((one) => <Fragment key={one}><span className="clip">{one}</span> </Fragment>) : null}</span>;
}

const lessonStep = ({ subject }: Board) => (subject.kind === 'walk' ? (subject.walk?.board.id ?? null) : null);

/** Whether what a row is about is on the board now. `about` is the board the rows speak of, and `board` the one on show. */
function isOnBoard(board: Board, about: Board, spot: Spot): boolean {
  const { show, trial, line, retry } = board;
  if (spot.kind === 'event') return show ? show.event === spot.event.id : trial ? trial.find?.id === spot.event.id : lessonStep(board) === spot.event.id;
  if (board !== about || show || trial || retry !== null) return false;
  // A game that goes on from a puzzle is not that puzzle, and a press leads back to it.
  if (board.subject.kind === 'play') return false;
  const session = sessionOf(board);
  return session ? session.index === spot.ply : line.cursor === spot.ply && shownFen(board) === spot.fen;
}

/** Puts what a row is about on the board, on the one of the thread that it belongs to. */
function put(spot: Spot) {
  const thread = activeThread(workspace.get());
  if (spot.kind === 'event') {
    const lesson = thread.boards.find((board) => lessonStep(board) === spot.event.id);
    if (!lesson) return showEventAt(spot.event, pointIn(spot.event));
    showBoard(lesson.id);
    // The step of the lesson lies under whatever is laid over it.
    return goBack();
  }
  const about = toldBoard(thread);
  showBoard(about.id);
  if (sessionOf(about)) openPuzzleAt(spot.ply);
  else goTo(spot.ply);
}

/** The same for every step, so that the words of a long talk are not read through again with each. */
const HANDS: Omit<Hands, 'side'> = {
  show: put,
  play: ({ start, moves }) => showMoves(start, moves, moves.length),
  stand: showEventAt,
  replay: showEvent,
  openSet,
  openLesson,
  again: askAgain,
  hear,
};

function Conversation({ thread, phone }: { readonly thread: Thread; readonly phone: boolean }) {
  const { words, boards, active } = thread;
  const chat = chatHere(thread);
  const color = wornColor(useAppearance(), thread.color);
  const board = boardOf(thread);
  const about = toldBoard(thread);
  const known = useKnown(about);
  const waits = useWaits(about);
  // What is being typed takes nothing away.
  if (isUntouched({ ...thread, name: null, draft: '' })) return <div className="scroll" tabIndex={-1}><Start color={color} /></div>;
  if (words === 'failed') return <div className="scroll"><div className="talk"><Failed onRetry={() => void readWords(thread.id)}>The words of this thread did not come.</Failed></div></div>;
  if (words !== 'here' && chat.items.length === 0 && chat.sessionId !== null) return <div className="scroll"><div className="talk"><Skeleton label="Reading the talk" lines={4} /></div></div>;
  const hands: Hands = { ...HANDS, side: about.side };
  const lines = boardLines({ boards, active });
  // That a piece was lost is said once: beside a board in the bar, which has no room for it on a phone.
  const stands = standsOf(about, phone ? known : { ...known, lost: null });
  const puzzle = isUnsolved(about) ? sessionOf(about)?.puzzle : null;
  const items = puzzle ? untilSolved(chat.items, puzzle.puzzle) : chat.items;
  const entries = entriesOf(items, toldOf(about, known, chat.items), stands);
  const step = about.subject.kind === 'walk' ? (chat.items.findLast((item) => item.local !== undefined)?.id ?? null) : null;
  if (entries.length === 0 && waits) return <div className="scroll"><div className="talk"><Skeleton label="Looking at it" /></div></div>;
  return <Talk key={thread.id} phone={phone} chat={chat} read={words === 'here'} entries={entries} choices={choicesNow(thread)} answers={stands && (stands.tried || about.trial) ? stands.parts.join('\n') : null} step={step} lines={lines} onBoard={(spot) => isOnBoard(board, about, spot)} hands={hands} />;
}
