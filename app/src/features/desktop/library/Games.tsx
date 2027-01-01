// The page of games: a table of all of them, with what narrows it over it. The board beside it shows the game one is at,
// where it turned, and under the board stands what happened there.
import { use, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';

import { useSite } from '@/api/site';
import type { GameReview, GameSummary, Job } from '@/api/types';

import { goThroughIt, lookAt, lookAway, openGame, openThread, playStockfish, showBoard, toAccount } from '../drive/actions';
import { useCanFetch, useGame, usePlayer } from '../drive/data';
import { AT_ONCE, EVERY, NOT_COUNTED, pageKey, refreshGames, useGamePage, useGames, type Asked } from '../games';
import { Icon } from '../Icon';
import { isGoing, startJob, useJobs } from '../jobs';
import { reload } from '../resource';
import { doingWords } from '../shell/first/told';
import { wentBack } from '../shell/history';
import type { Board } from '../store/model';
import { gameBoard, gameLoaded } from '../store/subjects';
import { newId, useWorkspace, workspace } from '../store/workspace';
import { Blank, Btn, Failed, Field, IconBtn, MenuBtn, Notice, Segment, Skeleton, type MenuItem } from '../ui';
import { AddGame } from './games/AddGame';
import { askedLast, keepAsked } from './games/asked';
import { aboutHere, endHere, gamesHere, narrowed, rowHere, saidHere, type GameHere } from './games/here';
import { countWords, filterWords, KINDS, ORDERS, OTHERS, sortedBy, whichOthers, type Whose } from './games/table';
import { GameTable, type Place, type TableHandle } from './games/GameTable';
import { didTurn, endWords, jobWords, rowOf, timeLeft, turnWords, type Mark } from './games/words';
import { Filter, Opened, Page, Rows, Section, UnderBoard } from './Page';

// ---------- the board of the page ----------

const NAMES = { turned: 'Where it turned', ended: 'How it ended' } as const;

/**
 * A game on the board of the page: where it turned, or how it ended. Its list has that position already, so it is there at
 * once, and the moves around it come after.
 */
function boardFor(game: GameSummary, review: GameReview | null): Board {
  const kept = workspace.get().look?.boards.find(({ subject }) => subject.kind === 'game' && subject.id === game.id);
  // Once Stockfish has looked at it, it stands where it turned and no longer where it ended.
  const name = didTurn(review ?? game) ? NAMES.turned : NAMES.ended;
  if (kept && kept.name === name && (kept.line.moves.length > 0 || !review)) return kept;
  const board = { ...(kept ?? gameBoard(newId(), game)), name };
  if (review) return gameLoaded(board, review, review.report?.turning_ply ?? Number.MAX_SAFE_INTEGER);
  return game.board && board.subject.kind === 'game' ? { ...board, subject: { ...board.subject, ready: true }, line: { start: game.board.fen, moves: [], cursor: 0 } } : board;
}

/** The moves of a game are read once one has stayed at it for a moment: a key that is held down passes ten in a second. */
const STAY_MS = 160;

type Shown = GameSummary | GameHere;
const isHere = (one: Shown): one is GameHere => 'thread' in one;

/** Where a game stands: on a page of a list, or on a board of a thread. What is known of it can be another thing a moment later. */
interface Listed {
  readonly id: string;
  readonly asked: Asked;
  readonly page: number;
}
type Spot = Listed | { readonly here: string };
const listed = (game: Pick<GameSummary, 'id'>, asked: Asked, index = 0): Listed => ({ id: game.id, asked, page: Math.floor(index / AT_ONCE) });

/**
 * A game as it is now, by its place in a list. When others have pushed it from there its review says the same of it, and
 * that one also knows sooner than the list that Stockfish has looked at it.
 */
function useListed(spot: Listed | null, reads: boolean) {
  const { data: list } = useGamePage(spot?.asked ?? EVERY, spot && spot.page);
  const { data: review } = useGame(spot && reads ? spot.id : null);
  const row = list?.games.find(({ id }) => id === spot?.id);
  return { game: row && (row.analysed || !review?.analysed) ? row : review, review };
}

/** Shows the first game until another is pointed at. It is null when there is none, and undefined until that is known. */
function useBoardOf(first: Spot | null | undefined, games: readonly GameHere[]) {
  const [pointed, setPointed] = useState<Spot | null>(null);
  const spot = pointed ?? first ?? null;
  const none = pointed === null && first === null;
  const at = spot && 'id' in spot ? spot : null;
  const here = (spot && 'here' in spot && games.find(({ board }) => board.id === spot.here)) || null;
  const id = at?.id ?? here?.board.id ?? null;
  const [stayed, setStayed] = useState(id);
  useEffect(() => {
    const timer = setTimeout(() => setStayed(id), STAY_MS);
    return () => clearTimeout(timer);
  }, [id]);
  const { game, review } = useListed(at, stayed === id || pointed === null);
  const known = game !== null;
  const empty = useWorkspace().look === null;
  const opened = use(Opened);
  useLayoutEffect(() => {
    if (!opened) return;
    if (here) lookAt([endHere(here, newId())]);
    else if (game) lookAt([boardFor(game, review)]);
    else if (none) lookAway();
    // Only another game, or its moves, change what is on show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, known, review, empty, none, opened]);
  return { shown: here ?? game, id, at, point: setPointed };
}

// ---------- the page ----------

/** What the list was narrowed to, also before the page was loaded, and where in it one was, for when it opens again. */
let left: { readonly asked: Asked; readonly place: Place; readonly game: Listed | null } = { asked: askedLast(), place: { top: 0, row: 0 }, game: null };

export function Games() {
  const { data, error } = useGames();
  const { hosted } = useSite();
  const fetches = useCanFetch();
  const player = usePlayer().data;
  const jobs = useJobs();
  const [adding, setAdding] = useState(false);
  const newest = data?.games[0] ?? null;
  const none = data !== null && newest === null;
  const others = useGamePage(NOT_COUNTED, none ? 0 : null);
  const other = others.data?.games[0] ?? null;
  const here = gamesHere(useWorkspace().threads);
  const first = newest ? listed(newest, EVERY) : here[0] ? { here: here[0].board.id } : other ? listed(other, NOT_COUNTED) : none && others.data ? null : undefined;
  const board = useBoardOf(left.game ?? first, here);

  const failed = error && !data ? { why: error, key: pageKey(EVERY, 0) } : others.error && !others.data ? { why: others.error, key: pageKey(NOT_COUNTED, 0) } : null;
  // Whoever has only games against Stockfish is not told first that there are none.
  if (!data || (none && !others.data)) return <Page name="Games">{failed ? <Failed onRetry={() => reload(failed.key)}>{failed.why}</Failed> : <Skeleton label="Loading your games" rows={8} />}</Page>;

  const ways: MenuItem[] = [
    ...(!player ? [] : player.site ? [{ id: 'look', label: 'Look for new games', icon: 'refresh-cw', run: () => void refreshGames() } as const] : [{ id: 'bring', label: 'From Chess.com or Lichess', icon: 'user', run: toAccount } as const]),
    // The hosted copy keeps no games of anybody else.
    ...(hosted ? [] : [{ id: 'paste', label: 'Paste a game', icon: 'clipboard-paste', run: () => setAdding(true) } as const]),
  ];
  const add = !fetches || ways.length === 0 ? null : (
    <MenuBtn title="Add games" label="Add games" items={ways} bare className="ib add">
      <Icon name="plus" />
    </MenuBtn>
  );
  const fetching = jobs.find(({ kind }) => kind !== 'game') ?? null;
  const onTheirWay = fetching !== null && isGoing(fetching);
  const goes = (asked: Asked) => {
    const games = narrowed(here, asked);
    return (
      <>
        {fetching ? <Fetching key={`${fetching.id} ${fetching.step}`} job={fetching} /> : null}
        {games.length > 0 ? <Here games={games} few={newest ? 1 : 3} shown={board.id} onPoint={(id) => board.point({ here: id })} /> : null}
        <Under shown={board.shown} jobs={jobs} fetches={fetches} />
      </>
    );
  };
  return (
    <>
      {newest || other ? (
        <All every={newest ? EVERY : NOT_COUNTED} first={newest ? left.asked : NOT_COUNTED} jobs={jobs} seen={player?.analysed_games ?? null} add={add} board={board}>
          {goes}
        </All>
      ) : (
        <Page name="Games" lead={here.length > 0 ? 'None of your own yet.' : undefined} tools={add}>
          {here.length > 0 ? null : (
            <Blank
              title={onTheirWay ? 'Your games are on the way' : 'No games yet'}
              detail={blankWords({ onTheirWay, fetches, hosted })}
              action={
                <>
                  <Btn look="ink" onClick={() => playStockfish()}>Play now</Btn>
                  {!fetches || !player || player.site ? null : <Btn onClick={toAccount}>From Chess.com or Lichess</Btn>}
                </>
              }
            />
          )}
          {goes(EVERY)}
        </Page>
      )}
      {adding ? <AddGame onClose={() => setAdding(false)} /> : null}
    </>
  );
}

/** What there is to do without a game. The hosted copy goes through the player's own games, and not through one that they play here. */
function blankWords({ onTheirWay, fetches, hosted }: { readonly onTheirWay: boolean; readonly fetches: boolean; readonly hosted: boolean }): string {
  if (onTheirWay) return hosted ? 'Meanwhile you can play one against Stockfish.' : 'Meanwhile you can play one, and we go through it together.';
  if (!fetches) return hosted ? 'You can play one against Stockfish.' : 'Play one, and we go through it together.';
  return hosted ? 'Play one against Stockfish, or bring yours and we go through them together.' : 'Play one, or bring yours, and we go through them together.';
}

// ---------- under the board ----------

/** What is on the board, and the one thing to do with it. */
function Under({ shown, jobs, fetches }: { readonly shown: Shown | null; readonly jobs: readonly Job[]; readonly fetches: boolean }) {
  const { hosted } = useSite();
  if (!shown) return null;
  if (isHere(shown)) return <UnderBoard title={saidHere(shown)} acts={<Btn look="ink" onClick={() => goThrough(shown)}>Go through it</Btn>}>{aboutHere(shown, hosted)}</UnderBoard>;
  const going = jobs.find((job) => job.game_id === shown.id && isGoing(job));
  const look = () => {
    void startJob({ kind: 'game', game: shown.id }, rowOf(shown).title);
    openGame(shown);
  };
  const waits = !shown.analysed && !going && fetches;
  return (
    <UnderBoard title={endWords(shown)} acts={<Btn look="ink" onClick={waits ? look : () => openGame(shown)}>{waits ? 'Look at it now' : 'Go through it'}</Btn>}>
      {going && !going.ready ? `${jobWords(going)}.` : turnWords(shown.verdict)}
    </UnderBoard>
  );
}

// ---------- against Stockfish ----------

/** On the board it was played on, in its thread. */
function openHere({ thread, board }: GameHere) {
  openThread(thread);
  showBoard(board.id);
}
function goThrough(game: GameHere) {
  openHere(game);
  void goThroughIt();
}

/** The games that nobody has gone through yet. */
function Here({ games, few, shown, onPoint }: { readonly games: readonly GameHere[]; /** As many as are worth a look at once. */ readonly few: number; readonly shown: string | null; readonly onPoint: (board: string) => void }) {
  const [all, setAll] = useState(false);
  const { hosted } = useSite();
  return (
    <Section
      title="Against Stockfish"
      detail="These do not count in your progress."
      filter={games.length > few && !all ? <button type="button" className="filter" onClick={() => setAll(true)}>{`All ${games.length}`}</button> : undefined}
    >
      <Rows
        label="Against Stockfish"
        rows={(all ? games : games.slice(0, few)).map((game) => ({
          id: game.board.id,
          fen: game.board.line.moves.at(-1)!.fen,
          flip: game.board.side === 'black',
          ...rowHere(game, hosted),
          current: game.board.id === shown,
          onClick: () => openHere(game),
        }))}
        onPoint={onPoint}
      />
    </Section>
  );
}

// ---------- what goes on ----------

/** What is being fetched or analysed. How long it takes is only said once this computer has shown it. */
function Fetching({ job }: { readonly job: Job }) {
  const mark: Mark = { at: Date.parse(job.updated_at), done: job.done };
  const [first] = useState(mark);
  if (job.status === 'failed') return <Failed onRetry={() => void startJob(job.kind === 'first' ? { kind: 'first' } : { kind: 'refresh', days: 7 })}>{job.error ?? 'New games could not be fetched.'}</Failed>;
  // A look for new games has words of its own, unless somebody or something is waited for.
  const waits = job.kind === 'first' || job.asleep || Boolean(job.ahead);
  return <Notice>{[waits ? doingWords(job) : jobWords(job), timeLeft(first, mark, job.total)].filter(Boolean).join(', ')}</Notice>;
}

// ---------- all of them ----------

const TYPING_MS = 250;
const OUTCOMES = [{ value: 'all', label: 'All' }, { value: 'won', label: 'Won' }, { value: 'lost', label: 'Lost' }, { value: 'drew', label: 'Drawn' }] as const;

function All({ every, first, jobs, seen, add, board, children }: {
  /** All there are: the player's own, or those of others for who has none. */
  readonly every: Asked;
  /** What it begins with. */
  readonly first: Asked;
  readonly jobs: readonly Job[];
  /** How many of the player's games were looked at. */
  readonly seen: number | null;
  readonly add: React.ReactNode;
  readonly board: ReturnType<typeof useBoardOf>;
  /** What stands over the table, by what that is narrowed to. */
  readonly children: (asked: Asked) => React.ReactNode;
}) {
  const [asked, setAsked] = useState(first);
  const [typed, setTyped] = useState(first.words);
  const [start] = useState(left.place);
  const [back] = useState(() => wentBack() && left.game !== null);
  const { data, error } = useGamePage(asked, 0);
  /** The list that stands there until the next one is here. */
  const [list, setList] = useState<{ readonly asked: Asked; readonly total: number; readonly others: Whose } | null>(null);
  if (data && (list?.asked !== asked || list.total !== data.total)) setList({ asked, total: data.total, others: whichOthers(data.games, data.total) });
  // A page without games of the player's own begins with those of others, and nobody asked for that.
  useEffect(() => {
    if (asked !== NOT_COUNTED) keepAsked(asked);
  }, [asked]);
  // The board goes along to the first game of a list that was asked for: here, or before the page was loaded again. It
  // begins with the game that was on it, or else with the newest of all.
  const began = useRef(left.game === null && first !== NOT_COUNTED ? EVERY : asked);
  const goAlong = useEffectEvent(() => {
    if (!data || pageKey(began.current, 0) === pageKey(asked, 0)) return;
    began.current = asked;
    if (data.games[0]) board.point(listed(data.games[0], asked));
  });
  useLayoutEffect(() => goAlong(), [data, asked]);
  const table = useRef<TableHandle>(null);
  useEffect(() => {
    const words = typed.trim();
    const timer = setTimeout(() => setAsked((now) => (now.words === words ? now : { ...now, words })), words ? TYPING_MS : 0);
    return () => clearTimeout(timer);
  }, [typed]);
  const narrow = (to: Partial<Asked>) => setAsked((now) => ({ ...now, ...to }));
  const everything = () => {
    setTyped('');
    setAsked(every);
  };
  const kinds: MenuItem[] = [
    ...KINDS.map(({ value, label }) => ({ id: value, label, on: asked.kind === value, run: () => narrow({ kind: value }) })),
    { id: 'both', label: 'All of them', head: 'Which', on: !asked.seen, run: () => narrow({ seen: false }) },
    { id: 'seen', label: 'Only those I have looked at', on: asked.seen, run: () => narrow({ seen: true }) },
    { id: 'others', label: OTHERS, head: 'Not in your progress', on: asked.kind === 'others', run: () => narrow({ kind: 'others' }) },
  ];
  const orders: MenuItem[] = ORDERS.map(({ id, label, sort, rising }) => ({ id, label, on: asked.sort === sort && asked.rising === rising, run: () => narrow({ sort, rising }) }));
  const tools = (
    <>
      <Segment label="How they ended" value={asked.outcome ?? 'all'} options={OUTCOMES} onChange={(value) => narrow({ outcome: value === 'all' ? null : value })} />
      <Filter title="Which games" items={kinds}>{filterWords(asked)}</Filter>
      {/* On a narrow page the table has no heads to press. */}
      <MenuBtn title="In which order" label="In which order" items={orders} bare className="ib order">
        <Icon name="arrow-down-up" />
      </MenuBtn>
      <div className="find">
        <Field
          label="Find a game"
          bare
          placeholder="Name or opening"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'Enter') table.current?.enter();
            else if (event.key === 'Escape' && typed !== '') setTyped('');
            else return;
            event.preventDefault();
            event.stopPropagation();
          }}
          action={typed === '' ? <Icon name="search" size={16} /> : <IconBtn icon="x" size={16} label="Clear" onClick={() => setTyped('')} />}
        />
      </div>
      {add}
    </>
  );
  const keep = (place: Place) => {
    left = { asked, place, game: board.at };
  };
  return (
    <Page name="Games" lead={list ? <span role="status">{countWords(list.asked, list.total, seen, list.others)}</span> : undefined} tools={tools}>
      {children(list?.asked ?? asked)}
      {error && !data ? (
        <Failed onRetry={() => reload(pageKey(asked, 0))}>{error}</Failed>
      ) : !list ? (
        <Skeleton label="Loading your games" rows={8} />
      ) : list.total === 0 ? (
        // The sentence under the name says it already.
        <div className="acts"><Btn look="quiet" onClick={everything}>All games</Btn></div>
      ) : (
        <GameTable
          asked={list.asked}
          order={asked}
          total={list.total}
          old={list.asked !== asked}
          shown={board.id}
          jobs={jobs}
          start={start}
          back={back}
          onSort={(sort) => setAsked((now) => sortedBy(now, sort))}
          onPoint={(game, index) => board.point(listed(game, list.asked, index))}
          onOpen={openGame}
          onLeft={keep}
          handle={table}
        />
      )}
    </Page>
  );
}
