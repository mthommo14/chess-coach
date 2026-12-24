// The web app: the threads, the board, and the sheet with the talk or a page of the library. It is one workspace at every
// width; on a phone the threads are in a drawer and the sheet is under the board.
import '../styles/old.css';
import '../styles/page.css';
import '../styles/side.css';
import '../styles/stage.css';
import '../styles/sheet.css';
import '../styles/pull.css';

import { useEffect, useLayoutEffect, useState, type CSSProperties } from 'react';

import { linesOver, useAppearance, wornColor } from '../appearance';
import { newGame, setUp } from '../board/play/open';
import { Table } from '../board/play/Table';
import { Controls, Stage } from '../board/Stage';
import { Coach } from '../coach/Coach';
import { sightOf, staysUp, type Sight } from '../coach/raised';
import { focusComposer } from '../coach/TextBox';
import { addBoard, closeBoard, deleteThread, flip, goBack, leaveLibrary, newThread, openThread, pasteBoard, renameBoard, renameThread, showBoard, stepBy, stepThread, toEnd, toStart, visit } from '../drive/actions';
import { useAiGames, usePlayer, useRows, useTraining } from '../drive/data';
import { Drivers } from '../drive/Drivers';
import { layoutOf, type Layout } from '../geometry';
import { useOver } from '../over';
import { usePage } from '../page';
import { shownFen } from '../store/line';
import type { LibraryView } from '../store/model';
import { boardNames, tabNames, titleOf } from '../store/names';
import { wayBack } from '../store/status';
import { isUnsolved } from '../store/subjects';
import { activeThread, boardOf, isLooking, placeOf, tintOf } from '../store/threads';
import { useWorkspace } from '../store/workspace';
import type { ThreadColor } from '../threads';
import { Tip } from '../Tip';
import { Bar, Drawer } from './Bar';
import { BoardTabs } from './Boards';
import { ErrorBoundary } from './ErrorBoundary';
import { usePageKeys, type KeyActs } from './pageKeys';
import { follow } from './history';
import { Paste } from './Paste';
import { sidePlaces } from './places';
import { Search } from './Search';
import { Side } from './Side';
import { Skips, useFocusKept } from './Skips';
import { useViewport } from './viewport';

export function Workspace() {
  const space = useWorkspace();
  const look = useAppearance();
  const worn = wornColor(look, tintOf(space));
  // A page of the library belongs to no thread, so only its board has a colour.
  usePage(space.library ? 'plain' : worn);
  // Before anything is drawn, because the address can lead somewhere else than to what was open last.
  useLayoutEffect(follow, []);
  const { width, height, above } = useViewport();
  const over = linesOver(look, usePlayer().data?.level.name ?? null);
  const layout = layoutOf(width, height, { typing: above?.height ?? null, over });
  const typing = layout.kind === 'phone' ? above : null;
  const sizes = {
    '--side': `${layout.side}px`,
    '--b': `${layout.board}px`,
    '--lines': `${layout.lines}px`,
    '--sheet-width': `${layout.sheet}px`,
    // The keyboard takes the foot of the window, and the text box stays over it.
    ...(typing ? { height: typing.height, top: typing.top } : {}),
  } as CSSProperties;
  return (
    <div className="cc app" data-typing={typing ? '' : undefined} style={sizes}>
      <ErrorBoundary root>
        <Rooms layout={layout} worn={worn} />
      </ErrorBoundary>
    </div>
  );
}

function Rooms({ layout, worn }: { readonly layout: Layout; readonly worn: ThreadColor }) {
  const space = useWorkspace();
  const look = useAppearance();
  const rows = useRows();
  const { data: player } = usePlayer();
  const { data: aiGames } = useAiGames();
  const { data: training } = useTraining();
  const [over, setOver] = useState<'search' | 'threads' | 'paste' | null>(null);
  /** The thread whose moves stand in place of its talk. Any other shows its talk. */
  const [movesOf, setMovesOf] = useState<string | null>(null);

  const { library } = space;
  const thread = activeThread(space);
  const place = placeOf(space);
  const board = boardOf(place);
  const names = library ? boardNames(place.boards) : tabNames(thread);
  const boards = place.boards.map((one, index) => ({ id: one.id, name: names[index]!, fen: shownFen(one), flip: one.orientation === 'black' }));
  const places = sidePlaces({ name: player ? player.name || player.username : null, games: player?.games ?? null, due: training?.again.due ?? null, live: Boolean(aiGames?.running) });
  const page = places.find((one) => one.view === library);
  // The page about the player says their name itself.
  const title = library === 'you' ? 'You' : page ? page.label : titleOf(thread);
  const moves = library ? null : { on: movesOf === thread.id, onToggle: () => setMovesOf((now) => (now === thread.id ? null : thread.id)) };
  const phone = layout.kind === 'phone' || layout.kind === 'side';

  /** What was on show when the sheet of a phone was pulled up over the board. Null while it is under the board. */
  const [raisedOver, setRaisedOver] = useState<Sight | null>(null);
  const sight = sightOf(space);
  if (raisedOver && (Object.keys(sight) as (keyof Sight)[]).some((key) => sight[key] !== raisedOver[key])) setRaisedOver(staysUp(raisedOver, space) ? sight : null);
  const up = raisedOver !== null && layout.kind === 'phone';
  const lower = () => setRaisedOver(null);
  useOver(up ? 1 : 0, lower);

  const [here, setHere] = useState({ at: library ?? thread.id, moved: false });
  if (here.at !== (library ?? thread.id)) setHere({ at: library ?? thread.id, moved: true });

  const search = () => setOver('search');
  /** The next thing is to say something. On a phone that would bring up the keyboard, over a board that can be played on. */
  const begin = () => {
    newThread();
    if (!phone) requestAnimationFrame(focusComposer);
  };
  /** Closing one thing does not close another that was opened from it. */
  const close = (what: typeof over) => () => setOver((now) => (now === what ? null : now));
  const acts: KeyActs = {
    search,
    new: begin,
    threadBefore: () => stepThread(-1),
    threadAfter: () => stepThread(1),
    back: () => stepBy(-1),
    on: () => stepBy(1),
    start: toStart,
    end: toEnd,
    type: focusComposer,
    turn: flip,
    // Out of what was entered last: the sheet over the board, what lies on the board, then the page.
    leave: up ? lower : library && wayBack(board) === null ? leaveLibrary : goBack,
  };
  usePageKeys(acts);
  const kept = useFocusKept(board.id);
  useEffect(() => {
    document.title = `${title} | ChessBrain`;
  }, [title]);

  const side = (kind: 'wide' | 'rail' | 'drawer') => (
    <Side<LibraryView>
      kind={kind}
      threads={rows.map(({ mini, ...row }) => ({ ...row, color: wornColor(look, row.color), fen: mini.fen, flip: mini.orientation === 'black' }))}
      open={library ? null : thread.id}
      places={places}
      place={library}
      boards={library ? undefined : boards}
      board={board.id}
      onBoard={showBoard}
      onOpen={openThread}
      onRename={renameThread}
      onDelete={deleteThread}
      onPlace={visit}
      onSearch={search}
      onNew={begin}
    />
  );
  return (
    <>
      <Drivers />
      <Skips />
      {/* Where one is now, for who does not see that another thread or page has come. */}
      <span className="sr-only" role="status">{here.moved ? title : ''}</span>
      {phone ? (
        <Bar
          thread={library ? null : { fen: shownFen(board), flip: board.orientation === 'black', color: wornColor(look, thread.color) }}
          title={title}
          icon={page?.icon}
          onMenu={() => setOver('threads')}
          moves={moves ?? undefined}
          controls={layout.kind === 'side' ? <Controls /> : undefined}
        />
      ) : (
        side(layout.kind === 'rail' ? 'rail' : 'wide')
      )}
      <main className="stage" id="board" aria-label="Board" data-thread={worn} inert={up} {...kept}>
        {phone ? null : (
          <BoardTabs
            boards={boards}
            active={board.id}
            onOpen={showBoard}
            edit={isLooking(space) ? undefined : { onRename: renameBoard, onClose: closeBoard, onAdd: addBoard, canCopy: !isUnsolved(board), onPaste: pasteBoard, onGame: () => newGame(), onSetUp: setUp }}
          />
        )}
        <ErrorBoundary key={board.id}>
          <Stage size={layout.board} />
        </ErrorBoundary>
      </main>
      <Coach title={title} two={layout.two} moves={moves} raised={layout.kind === 'phone' ? { up, onUp: (yes) => setRaisedOver(yes ? sight : null) } : null} />
      {over === 'threads' && phone ? <Drawer onClose={close('threads')}>{side('drawer')}</Drawer> : null}
      {over === 'search' ? <Search places={places} onPaste={() => setOver('paste')} onClose={close('search')} /> : null}
      {over === 'paste' ? <Paste onPaste={pasteBoard} onClose={close('paste')} /> : null}
      <Table />
      <Tip />
    </>
  );
}
