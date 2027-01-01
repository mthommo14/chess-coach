// The rail and the list, joined to the threads. Each is a part of its own, so that what changes in one of them, or on the
// board, does not draw the whole table again.
import { useDeferredValue, useMemo } from 'react';

import { useAppearance, wornColor } from '../appearance';
import { newGame, setUp } from '../board/play/open';
import { addBoard, closeBoard, deleteThread, openThread, renameBoard, renameThread, showBoard, visit } from '../drive/actions';
import { hangBoard, hangThread, layBeside, putAway, putBack } from '../drive/boards';
import { useAiGames, usePlayer, useRows, useTraining } from '../drive/data';
import type { Frame, Hold } from '../geometry';
import { hangingBeside, hangingFirst, hangingOf } from '../store/hanging';
import type { LibraryView } from '../store/model';
import { usePick, usePickSame } from '../store/pick';
import { isUnsolved } from '../store/subjects';
import { boardOnShow, isLooking } from '../store/threads';
import { useBoard } from '../store/workspace';
import { alongOf } from '../take/away';
import type { ThreadColor } from '../threads';
import { AllBoards } from './boards/AllBoards';
import { useBack, useDrawnBack, useTypedBack, type BackNow } from './boards/back';
import { sidePlaces } from './places';
import { Rail } from './Rail';
import { Side } from './Side';
import { thing } from './table/things';

/** The places of the library with what is known of each. */
export function usePlaces() {
  const { data: player } = usePlayer();
  const { data: aiGames } = useAiGames();
  const { data: training } = useTraining();
  return sidePlaces({ name: player ? player.name || player.username : null, games: player?.games ?? null, due: training?.again.due ?? null, live: Boolean(aiGames?.running) });
}

export function ThreadRail({ width, phone, under, beside, worn, onPaste, onNew, onAll }: { readonly width: number; readonly phone: boolean; /** The list lies over it. */ readonly under: boolean; readonly beside: string | null; readonly worn: ThreadColor; readonly onPaste: () => void; readonly onNew: () => void; readonly onAll: () => void }) {
  const look = useAppearance();
  const looking = usePick(isLooking);
  const open = usePick((space) => space.active);
  const active = usePick((space) => boardOnShow(space).id);
  const canCopy = usePick((space) => !isUnsolved(boardOnShow(space)));
  const [firstNow, besideNow] = [usePickSame(hangingFirst), usePickSame(hangingBeside)];
  const [firstLate, besideLate] = [useDeferredValue(firstNow), useDeferredValue(besideNow)];
  // A page that opens has the board of the thread beside it until its own is there, and on a table that is where it was. So
  // nothing at the edge has to move before the first frame of the page is out.
  const waits = usePick((space) => space.library !== null && space.look === null) && !phone;
  const [boards, threads] = waits ? [firstLate, besideLate] : [firstNow, besideNow];
  const worns = useMemo(() => threads.map((one) => ({ ...one, color: wornColor(look, one.color) })), [threads, look]);
  return (
    <Rail
      width={width}
      phone={phone}
      under={under}
      color={worn}
      boards={boards}
      active={active}
      beside={beside}
      edit={
        looking
          ? undefined
          : {
              onRename: boards.length === 1 ? (_, name) => renameThread(open, name) : renameBoard,
              onClose: closeBoard,
              onHang: hangBoard,
              onBeside: phone ? undefined : layBeside,
              onBack: putBack,
              onAdd: addBoard,
              canCopy,
              onPaste,
              onGame: () => newGame(),
              onSetUp: setUp,
            }
      }
      threads={worns}
      of={{ onOpen: openThread, onRename: renameThread, onDelete: deleteThread, onAway: putAway, onHang: hangThread }}
      onBoard={showBoard}
      onNew={onNew}
      onAll={onAll}
    />
  );
}

/** Every board of every thread, while one looks at them from one step back. */
export function EveryThread(place: { readonly frame: Frame; readonly hold: Hold; readonly beside: string | null }) {
  const now = useBack();
  const drawn = useDrawnBack();
  return drawn && <Everything key={drawn.turn} now={drawn} leaving={now === null} {...place} />;
}

function Everything({ now, leaving, frame, hold, beside }: { readonly now: BackNow; readonly leaving: boolean } & Parameters<typeof EveryThread>[0]) {
  const look = useAppearance();
  const threads = usePickSame(hangingOf);
  const worns = useMemo(() => threads.map((one) => ({ ...one, color: wornColor(look, one.color) })), [threads, look]);
  return (
    <AllBoards
      now={now}
      leaving={leaving}
      typed={useTypedBack()}
      frame={frame}
      hold={hold}
      threads={worns}
      active={usePick((space) => boardOnShow(space).id)}
      beside={beside}
      of={{
        onOpen: (thread, board) => {
          openThread(thread);
          showBoard(board);
        },
        onBeside: hold === 'table' ? layBeside : undefined,
        onRenameBoard: renameBoard,
        onClose: closeBoard,
        onRenameThread: renameThread,
        onDelete: deleteThread,
      }}
    />
  );
}

/** `onGone` is said when something in it leads away, for a phone, where it lies over everything. */
export function ThreadList({ away, onSearch, onNew, onAway, onGone }: { readonly away: boolean; readonly onSearch: () => void; readonly onNew: () => void; readonly onAway: () => void; readonly onGone: () => void }) {
  const look = useAppearance();
  const rows = useRows();
  const places = usePlaces();
  const library = usePick((space) => space.library);
  const open = usePick((space) => space.active);
  const along = alongOf(useBoard());
  const andGo = <T extends readonly unknown[]>(what: (...of: T) => void) => (...of: T) => {
    onGone();
    what(...of);
  };
  return (
    <Side<LibraryView>
      ref={thing('list')}
      away={away}
      threads={rows.map(({ mini, ...row }) => ({ ...row, color: wornColor(look, row.color), fen: mini.fen, flip: mini.orientation === 'black' }))}
      open={library ? null : open}
      places={places}
      place={library}
      along={along}
      onOpen={andGo(openThread)}
      onRename={renameThread}
      onDelete={deleteThread}
      onPlace={andGo((view: LibraryView) => visit(view))}
      onSearch={andGo(onSearch)}
      onNew={andGo(onNew)}
      onAway={onAway}
    />
  );
}
