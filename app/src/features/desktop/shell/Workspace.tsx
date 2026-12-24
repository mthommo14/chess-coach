// The web app: a table with the board on it, the sheets beside it, the boards that hang from its far edge, and the pill at
// its foot. A page of the library is a leaf over the sheets, with the same board on it. Where everything lies is worked out
// in geometry.ts and done in table/. What changes with every move is asked for by the parts themselves, so that a step
// does not draw all of this again.
import { useEffect, useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

import { useAppearance, wornColor } from '../appearance';
import { isSettingUp } from '../board/play/open';
import { Table } from '../board/play/Table';
import { hasSides } from '../board/sides';
import { Stage } from '../board/Stage';
import { Coach } from '../coach/Coach';
import { Scoresheet } from '../coach/Scoresheet';
import { focusComposer } from '../coach/TextBox';
import { flip, goBack, leaveLibrary, newThread, pasteBoard, stepBy, stepThread, toEnd, toStart } from '../drive/actions';
import { Drivers } from '../drive/Drivers';
import { holdOf, planOf, type Lying } from '../geometry';
import { useOver } from '../over';
import { usePage } from '../page';
import { titleOf } from '../store/names';
import { usePick } from '../store/pick';
import { wayBack } from '../store/status';
import { activeThread, boardOnShow, isLooking, tintOf } from '../store/threads';
import { workspace } from '../store/workspace';
import { Tip } from '../Tip';
import { useForward } from './boards/forward';
import { ErrorBoundary } from './ErrorBoundary';
import { follow } from './history';
import { ThreadList, ThreadRail, usePlaces } from './joined';
import { Leaf } from './Leaf';
import { usePageKeys, type KeyActs } from './pageKeys';
import { Paste } from './Paste';
import { Pill } from './Pill';
import { Search } from './Search';
import { Skips, useFocusKept } from './Skips';
import { Grip } from './table/Grip';
import { useKept } from './table/kept';
import { isInSight, sideOf } from './table/moving';
import { SheetHead } from './table/SheetHead';
import { bringBack, byKey, putAway, toggleBoth, toggleSheet } from './table/sheets';
import { Tongue } from './table/Tongue';
import { thing, useTable } from './table/things';
import { useRaised } from './useRaised';
import { useViewport } from './viewport';

export function Workspace() {
  const worn = wornColor(useAppearance(), usePick(tintOf));
  // A page of the library belongs to no thread, so only its board has a colour.
  usePage(usePick((space) => space.library !== null) ? 'plain' : worn);
  // Before anything is drawn, because the address can lead somewhere else than to what was open last.
  useLayoutEffect(follow, []);

  const { width, height, above } = useViewport();
  const frame = { width, height };
  const hold = holdOf(frame);
  const phone = hold !== 'table';
  const typing = phone ? above : null;

  const library = usePick((space) => space.library);
  const looking = usePick(isLooking);
  // Words that were looked up open nothing yet.
  const opened = usePick((space) => space.at !== null && !space.at.startsWith('?'));
  const names = usePick((space) => hasSides(boardOnShow(space)));
  const board = usePick((space) => boardOnShow(space).id);
  const place = usePick((space) => space.library ?? space.active);
  const thread = usePick((space) => titleOf(activeThread(space)));
  const places = usePlaces();
  // The page about the player says their name itself.
  const title = library === null ? thread : library === 'you' ? 'You' : (places.find((one) => one.view === library)?.label ?? thread);

  const [over, setOver] = useState<'search' | 'paste' | null>(null);
  const settingUp = usePick(isSettingUp);
  const [raised, setRaised] = useRaised();
  /** The list of a phone lies over everything while it is open. On a table it is a sheet like the others. */
  const [listed, setListed] = useState(false);
  const up = raised && hold === 'phone' && library === null;
  const listOver = listed && phone;
  useOver(up ? 1 : 0, () => setRaised(false));
  useOver(listOver ? 1 : 0, () => setListed(false));

  const moved = useKept();
  // The board of an open page has its place on a table. A phone has room for it only where one thing of the page is open.
  const lying: Lying = { page: library === null ? null : settingUp ? 'large' : !phone || (looking && opened) ? 'board' : 'none', names, up, list: listOver, typing: typing?.height ?? null };
  const plan = planOf(frame, lying, moved);
  const { things } = plan;
  useForward(board, null);
  useTable(plan, lying, moved);
  const inSight = { talk: isInSight('talk', plan), score: isInSight('score', plan), list: isInSight('list', plan) };
  const sides = { talk: sideOf('talk', plan, moved), score: sideOf('score', plan, moved) };

  const [here, setHere] = useState({ at: place, moved: false });
  if (here.at !== place) setHere({ at: place, moved: true });
  useEffect(() => {
    document.title = `${title} | ChessBrain`;
  }, [title]);

  /** Closing one thing does not close another that was opened from it. */
  const close = (what: typeof over) => () => setOver((now) => (now === what ? null : now));
  const search = () => setOver('search');
  /** The text box comes into sight, and the keyboard goes to it. A phone only opens its own keyboard within the press itself. */
  const type = () => {
    if (library === null && hold === 'phone') flushSync(() => setRaised(true));
    else if (library === null && !inSight.talk) bringBack('talk');
    focusComposer();
  };
  /** The next thing is to say something. On a phone that would bring up the keyboard, over a board that can be played on. */
  const begin = () => {
    newThread();
    if (!phone) requestAnimationFrame(focusComposer);
  };
  const toggleList = () => (phone ? setListed(!listed) : toggleSheet('list'));
  const acts: KeyActs = {
    search,
    new: begin,
    threadBefore: () => stepThread(-1),
    threadAfter: () => stepThread(1),
    back: () => stepBy(-1),
    on: () => stepBy(1),
    start: toStart,
    end: toEnd,
    type,
    turn: flip,
    // Out of what was entered last: the list or the sheet over the board, what lies on the board, then the page.
    leave: () => {
      if (listOver) setListed(false);
      else if (up) setRaised(false);
      else if (library && wayBack(workspace.onShow()) === null) leaveLibrary();
      else goBack();
    },
    list: byKey(toggleList),
    talk: byKey(() => toggleSheet('talk')),
    score: byKey(() => toggleSheet('score')),
    alone: byKey(toggleBoth),
  };
  usePageKeys(acts);
  const kept = useFocusKept(board);

  return (
    // The page of the library leaves the board its room.
    <div className="cc app" data-hold={hold} data-typing={typing ? '' : undefined} data-page={library ?? undefined} style={{ top: typing?.top, ['--b' as string]: `${plan.size}px` }}>
      <ErrorBoundary root>
        <Drivers />
        <Skips onText={type} />
        {/* Where one is now, for who does not see that another thread or page has come. */}
        <span className="sr-only" role="status">{here.moved ? title : ''}</span>
        {hold === 'side' ? null : <ThreadRail width={width} phone={phone} worn={worn} onNew={begin} onAll={toggleList} />}
        <main ref={thing('board')} className="stage" id="board" aria-label="Board" data-thread={worn} inert={listOver || things.board?.away} {...kept}>
          <div className="still" inert={up}>
            <ErrorBoundary key={board}>
              <Stage size={plan.size} names={plan.names} />
            </ErrorBoundary>
          </div>
          {up ? <button type="button" className="lower" aria-label="Back to the board" onClick={() => setRaised(false)} /> : null}
        </main>
        <Pill phone={phone} away={things.pill?.away === true} menu={{ open: phone ? listOver : inSight.list, onToggle: toggleList }} onAsk={hold === 'phone' || (hold === 'table' && !inSight.talk) ? type : null} />
        {things.score ? (
          <aside ref={thing('score')} className="score" data-sheet="score" data-ground="copy" aria-label="Scoresheet" inert={!inSight.score || listOver}>
            {phone ? null : <SheetHead of="score" side={sides.score} title={<h2>Scoresheet</h2>} />}
            <ErrorBoundary key={board}>
              <Scoresheet />
            </ErrorBoundary>
          </aside>
        ) : null}
        {things.gripScore ? <Grip of="score" size={plan.stacked ? things.score!.h : things.score!.w} flat={plan.stacked} /> : null}
        {things.tongueScore ? <Tongue of="score" side={sides.score} /> : null}
        <Coach title={thread} lies={{ hold, side: sides.talk, away: !inSight.talk || listOver, up, onUp: setRaised, typing: typing !== null, scored: phone && inSight.score }} />
        {things.gripTalk ? <Grip of="talk" size={things.talk!.w} flat={false} /> : null}
        {things.tongueTalk ? <Tongue of="talk" side={sides.talk} /> : null}
        {library ? <Leaf view={library} title={title} phone={phone} typing={typing !== null} under={listOver} /> : null}
        <ThreadList away={!inSight.list} onSearch={search} onNew={begin} onAway={() => (phone ? setListed(false) : putAway('list'))} onGone={() => setListed(false)} />
        {things.gripList ? <Grip of="list" size={things.list!.w} flat={false} /> : null}
        {over === 'search' ? <Search places={places} onPaste={() => setOver('paste')} onClose={close('search')} /> : null}
        {over === 'paste' ? <Paste onPaste={pasteBoard} onClose={close('paste')} /> : null}
        <Table />
        <Tip />
      </ErrorBoundary>
    </div>
  );
}
