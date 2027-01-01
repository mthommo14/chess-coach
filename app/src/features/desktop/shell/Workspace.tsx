// The web app: a table with the board on it, the sheets beside it, the boards that hang from its far edge, and the pill at
// its foot. A page of the library is a leaf over the sheets, with the same board on it. Where everything lies is worked out
// in geometry.ts and done in table/. What changes with every move is asked for by the parts themselves, so that a step
// does not draw all of this again.
import { useEffect, useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

import { turnEngine, useAppearance, wornColor } from '../appearance';
import { isSettingUp, newGame } from '../board/play/open';
import { Table } from '../board/play/Table';
import { hasSides } from '../board/sides';
import { Coach } from '../coach/Coach';
import { Scoresheet } from '../coach/Scoresheet';
import { focusComposer } from '../coach/TextBox';
import { flip, goBack, leaveLibrary, newThread, pasteBoard, stepBy, stepThread, toEnd, toStart, visit } from '../drive/actions';
import { bringToTable } from '../drive/boards';
import { Drivers } from '../drive/Drivers';
import { keepFirstScreen } from '../early/keep';
import { holdOf, planOf, type Lying } from '../geometry';
import { stepOut } from '../library/out';
import { HowMenu } from '../library/teach';
import { useOver } from '../over';
import { usePage } from '../page';
import type { LibraryView } from '../store/model';
import { sheetName, tabName, titleOf } from '../store/names';
import { usePick, usePickSame } from '../store/pick';
import { wayBack } from '../store/status';
import { activeThread, boardOnShow, isLooking, pairOf, tintOf } from '../store/threads';
import { OnBoard, workspace } from '../store/workspace';
import { Tip } from '../Tip';
import { back, useBack } from './boards/back';
import { useForward } from './boards/forward';
import { OnTable } from './boards/OnTable';
import { usePinch } from './boards/usePinch';
import { ErrorBoundary } from './ErrorBoundary';
import { useFold } from './fold/fold';
import { menu, useMenu } from './fold/menu';
import { Unfold } from './fold/Unfold';
import { follow } from './history';
import { EveryThread, ThreadList, ThreadRail, usePlaces } from './joined';
import { Keys } from './Keys';
import { Leaf } from './Leaf';
import { useNaming } from './naming';
import { usePageKeys, type KeyActs } from './pageKeys';
import { Paste } from './Paste';
import { Pill } from './Pill';
import { showsOne } from './places';
import { Search } from './Search';
import { Skips, toBoard, useFocusKept } from './Skips';
import { Grip } from './table/Grip';
import { useKept } from './table/kept';
import { isInSight, sideOf } from './table/moving';
import { SheetHead } from './table/SheetHead';
import { bringBack, byKey, layList, putAway, toggleBoth, toggleSheet } from './table/sheets';
import { Tongue } from './table/Tongue';
import { thing, useTable } from './table/things';
import { useRaised } from './useRaised';
import { useViewport } from './viewport';

export function Workspace() {
  const look = useAppearance();
  const worn = wornColor(look, usePick(tintOf));
  // That of the thread, also while a page of the library lies over it, which has its own (Leaf.tsx): a new one here
  // styles everything there is again, in the frame in which the page begins to grow.
  usePage(wornColor(look, usePick((space) => activeThread(space).color)));
  // Before anything is drawn, because the address can lead somewhere else than to what was open last.
  useLayoutEffect(follow, []);
  useEffect(keepFirstScreen, []);

  const { above, ...frame } = useViewport();
  const hold = holdOf(frame);
  const phone = hold !== 'table';
  const menuNow = useMenu();
  const stepped = useBack();
  // The keyboard of a phone is up for the talk, or for the field in the pill, which then stands on it.
  const looksFor = menuNow !== null || stepped !== null;
  const typing = phone && !looksFor ? above : null;
  const finding = phone && looksFor ? above : null;
  const naming = useNaming() && typing !== null;

  const library = usePick((space) => space.library);
  const looking = usePick(isLooking);
  const opened = usePick((space) => space.library !== null && showsOne(space.library, space.at));
  const settingUp = usePick(isSettingUp);
  // On a phone the board of a puzzle keeps the room that they would take.
  const names = usePick((space) => hasSides(boardOnShow(space)) && !(phone && boardOnShow(space).subject.kind === 'puzzles'));
  const board = usePick((space) => boardOnShow(space).id);
  // Two boards of the thread can lie beside each other, and one of them is on show. A phone has room for that one only.
  const pair = usePickSame((space) => (space.library === null ? pairOf(activeThread(space)) : null));
  const [left, right] = (phone ? null : pair) ?? [board, null];
  const beside = left === board ? right : left;
  const place = usePick((space) => space.library ?? space.active);
  const thread = usePick((space) => titleOf(activeThread(space)));
  const places = usePlaces();
  // The page about the player says their name itself.
  const title = library === null ? thread : library === 'you' ? 'You' : (places.find((one) => one.view === library)?.label ?? thread);

  const [pasting, setPasting] = useState(false);
  const [raised, setRaised] = useRaised();
  /** The thread whose moves stand in place of its talk in the one sheet of a phone. Any other shows its talk. */
  const [movesOf, setMovesOf] = useState<string | null>(null);
  const active = usePick((space) => space.active);
  /** The list of a phone lies over everything while it is open. On a table it is a sheet like the others. */
  const [listed, setListed] = useState(false);
  const up = raised && hold === 'phone' && library === null;
  const listOver = listed && phone;
  useOver(up ? 1 : 0, () => setRaised(false));
  useOver(listOver ? 1 : 0, () => layList(false, setListed));
  useOver(stepped ? 1 : 0, back.leave);
  useOver(menuNow ? 1 : 0, menu.close);

  const moved = useKept();
  // The board of an open page has its place on a table. A phone has room for it only where one thing of the page is open.
  const lying: Lying = { page: library === null ? null : settingUp ? 'large' : !phone || (looking && opened) ? 'board' : 'none', names, two: right === null ? null : board === right ? 'r' : 'l', back: stepped, up, list: listOver, typing: typing?.height ?? null, naming, finding: finding?.height ?? null };
  const plan = planOf(frame, lying, moved);
  const { things } = plan;
  useForward(library !== null && things.board?.away ? null : left, right, stepped !== null);
  useTable(plan, lying, moved);
  useFold(plan, library, menuNow);
  const banded = hold === 'phone' && lying.page === 'board' && things.board?.away !== true;
  /** In the corner of a page it is too small for a finger to play on, and a press brings it to the table. How the board looks is only an example. */
  const pressed = banded && library !== 'you';
  const inSight = { talk: isInSight('talk', plan), score: isInSight('score', plan), list: isInSight('list', plan) };
  const inPlace = phone && !inSight.score && movesOf === active;
  /** Asked by itself: with its place in hand the whole scoresheet would be drawn again for every width of the window. */
  const hasScore = things.score !== null;
  const sides = { talk: sideOf('talk', plan, moved), score: sideOf('score', plan, moved) };
  /** The board that the scoresheet is about. While nobody can see it, it keeps the one that was seen on it last. */
  const [scored, setScored] = useState(board);
  if (inSight.score && scored !== board) setScored(board);
  const sheet = usePick((space) => (right === null ? null : tabName(activeThread(space), scored)) ?? sheetName(workspace.board(scored) ?? boardOnShow(space)));

  const [here, setHere] = useState({ at: place, moved: false });
  if (here.at !== place) setHere({ at: place, moved: true });
  useEffect(() => {
    document.title = `${title} | ChessBrain`;
  }, [title]);

  /** The text box comes into sight, and the keyboard goes to it. A phone only opens its own keyboard within the press itself. */
  const type = () => {
    if (library === null && hold === 'phone') flushSync(() => setRaised(true));
    else if (library === null && !inSight.talk) bringBack('talk');
    focusComposer();
  };
  /** The next thing is to say something. On a phone that would bring up the keyboard, over a board that can be played on. */
  const begin = () => {
    newThread();
    back.close();
    if (!phone) requestAnimationFrame(focusComposer);
  };
  const toggleList = () => (phone ? layList(!listed, setListed) : toggleSheet('list'));
  /** All the boards are looked at, and nothing else lies over them. */
  const stepBack = () => {
    setRaised(false);
    setListed(false);
    back.open();
  };
  usePinch(stepBack);
  /** The button for it goes with its press, and whoever pressed it with a key is at the board. */
  const lower = () => {
    flushSync(() => setRaised(false));
    toBoard()?.focus({ preventScroll: true });
  };
  const goTo = (view: LibraryView) => byKey(() => visit(view));
  const acts: KeyActs = {
    search: byKey(() => menu.open('places')),
    keys: byKey(() => menu.open('keys')),
    home: byKey(begin),
    boards: stepBack,
    play: byKey(() => newGame()),
    games: goTo('games'),
    puzzles: goTo('puzzles'),
    lessons: goTo('lessons'),
    encyclopedia: goTo('encyclopedia'),
    progress: goTo('progress'),
    ai: goTo('ai'),
    you: goTo('you'),
    new: begin,
    threadBefore: () => stepThread(-1),
    threadAfter: () => stepThread(1),
    back: () => stepBy(-1),
    on: () => stepBy(1),
    start: toStart,
    end: toEnd,
    type,
    turn: flip,
    engine: turnEngine,
    // Out of what was entered last: the list or the sheet over the board, what lies on the board, then the page, from a
    // place inside it to where it begins.
    leave: () => {
      if (listOver) layList(false, setListed);
      else if (up) setRaised(false);
      else if (!library || wayBack(workspace.onShow()) !== null) goBack();
      else if (!stepOut()) leaveLibrary();
    },
    list: byKey(toggleList),
    talk: byKey(() => toggleSheet('talk')),
    score: byKey(() => toggleSheet('score')),
    alone: byKey(toggleBoth),
  };
  usePageKeys(acts);
  const kept = useFocusKept(board);
  const lies = { two: right !== null, plan, worn, kept };

  return (
    // No size of the plan stands here for the styles: everything on the table would be styled again with each change of it.
    <div className="cc app" data-hold={hold} data-typing={typing ? '' : undefined} data-naming={naming ? '' : undefined} data-page={library ?? undefined} data-back={stepped ? '' : undefined} style={{ top: (typing ?? finding)?.top }}>
      <Drivers beside={beside} />
      {/* Among all boards there is nothing to go past, and what these lead to is not there. */}
      {stepped ? null : <Skips onText={type} board={!listOver && !up && !pressed && things.board?.away !== true} />}
      {/* Where one is now, for who does not see that another thread or page has come. */}
      <span className="sr-only" role="status">{here.moved ? title : ''}</span>
      {/* The title of a thread stands on the coach's sheet, and here while that is put away. */}
      {library === null && !stepped && (!inSight.talk || listOver) ? <h1 className="sr-only">{title}</h1> : null}
      {hold === 'side' || stepped ? null : <ThreadRail width={frame.width} phone={phone} under={listOver} beside={beside} worn={worn} onPaste={() => setPasting(true)} onNew={begin} onAll={stepBack} />}
      <EveryThread frame={frame} hold={hold} beside={beside} />
      <OnTable at="board" id={left} meant={left === board} away={listOver || stepped !== null || things.board?.away === true} under={up || pressed} {...lies}>
        {up ? <button type="button" className="lower" aria-label="Back to the board" onClick={lower} /> : null}
        {pressed ? <button type="button" className="lower" aria-label="Put this on the table" onClick={bringToTable} /> : null}
      </OnTable>
      {right === null ? null : <OnTable at="beside" id={right} meant={right === board} away={stepped !== null} {...lies} />}
      <Pill phone={phone} room={things.pill?.w ?? 0} boarded={things.board?.away !== true} away={things.pill?.away === true} heard={inSight.talk && !inPlace && !listOver} raised={up} onAsk={hold === 'phone' || (hold === 'table' && !inSight.talk) ? type : null} />
      {hasScore ? (
        <aside ref={thing('score')} className="score" data-sheet="score" data-ground="copy" data-over={plan.stacked || undefined} data-under={plan.under || undefined} aria-label="Scoresheet" inert={!inSight.score || listOver}>
          {phone ? null : <SheetHead of="score" side={sides.score} title={<h2>{sheet}</h2>} />}
          <OnBoard value={scored}>
            <ErrorBoundary key={scored}>
              <Scoresheet />
            </ErrorBoundary>
          </OnBoard>
        </aside>
      ) : null}
      {things.gripScore ? <Grip of="score" size={plan.stacked ? things.score!.h : things.score!.w} flat={plan.stacked} /> : null}
      {things.tongueScore ? <Tongue of="score" side={sides.score} /> : null}
      <Coach title={thread} lies={{ hold, side: sides.talk, away: !inSight.talk || listOver, up, onUp: setRaised, typing: typing !== null, scored: phone && inSight.score, moves: inPlace, onMoves: (yes) => setMovesOf(yes ? active : null) }} />
      {things.gripTalk ? <Grip of="talk" size={things.talk!.w} flat={false} /> : null}
      {things.tongueTalk ? <Tongue of="talk" side={sides.talk} /> : null}
      {library ? <Leaf key={library} view={library} title={title} size={plan.size} boarded={hold === 'phone' ? banded : lying.page === 'board'} banded={banded} phone={phone} typing={typing !== null} under={listOver} /> : null}
      <Unfold plan={plan}>
        {(now) => (now.what === 'keys' ? <Keys /> : <Search places={places} typing={now.typing} touch={phone} onPaste={() => setPasting(true)} onHome={begin} onBoards={stepBack} />)}
      </Unfold>
      <ThreadList away={!inSight.list} onSearch={() => menu.open('places')} onNew={begin} onAway={() => (phone ? layList(false, setListed) : putAway('list'))} onGone={() => setListed(false)} />
      {things.gripList ? <Grip of="list" size={things.list!.w} flat={false} /> : null}
      {pasting ? <Paste onPaste={pasteBoard} onClose={() => setPasting(false)} /> : null}
      <Table />
      <HowMenu />
      <Tip />
    </div>
  );
}
