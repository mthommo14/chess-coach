// The page of games: what the last one turned on, and all of them by time. The board beside it shows the game that is
// pointed at, where it turned.
import '../styles/games.css';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { useSite } from '@/api/site';
import type { GameReview, GameSummary, Job } from '@/api/types';

import { lookAt, openGame, playStockfish } from '../drive/actions';
import { useGame, usePlayer } from '../drive/data';
import { listKey, moreGames, refreshGames, useGameList, useGames, useOthers, type Asked, type Filter as Kind, type GameList } from '../games';
import { Icon } from '../Icon';
import { isGoing, startJob, useJobs } from '../jobs';
import { reload } from '../resource';
import type { Board, Subject } from '../store/model';
import { gameBoard, gameLoaded } from '../store/subjects';
import { newId, useWorkspace, workspace } from '../store/workspace';
import type { ThreadColor } from '../threads';
import { Blank, Btn, Failed, Field, IconBtn, MenuBtn, Notice, Skeleton, type MenuItem } from '../ui';
import { AddGame } from './games/AddGame';
import { didTurn, filterName, FILTERS, jobWords, leadOf, rowOf, sectionsOf, timeLeft, type Mark, type Section as Part } from './games/words';
import { Filter, Page, Rows, Section } from './Page';
import { useThreadColors } from './sight';

// ---------- the board of the page ----------

const NAMES = { turned: 'Where it turned', ended: 'How it ended' } as const;

/**
 * A game on the board of the page: where it turned, or how it ended. Its list has that position already, so it is there at
 * once, and the moves around it come after.
 */
function boardFor(game: GameSummary, review: GameReview | null): Board {
  const kept = workspace.get().look?.boards.find(({ subject }) => subject.kind === 'game' && subject.id === game.id);
  if (kept && (kept.line.moves.length > 0 || !review)) return kept;
  const board = { ...(kept ?? gameBoard(newId(), game)), name: didTurn(game) ? NAMES.turned : NAMES.ended };
  if (review) return gameLoaded(board, review, review.report?.turning_ply ?? Number.MAX_SAFE_INTEGER);
  return game.board && board.subject.kind === 'game' ? { ...board, subject: { ...board.subject, ready: true }, line: { start: game.board.fen, moves: [], cursor: 0 } } : board;
}

/** Shows the first game until another is pointed at. */
function useBoardOf(first: GameSummary | null) {
  const [pointed, setPointed] = useState<GameSummary | null>(null);
  const game = pointed ?? first;
  const { data: review } = useGame(game?.id ?? null);
  const empty = useWorkspace().look === null;
  // Before anything is drawn, so that the board of the thread is not seen for a moment.
  useLayoutEffect(() => {
    if (game) lookAt([boardFor(game, review)]);
    // Only another game, or its moves, change what is on show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.id, review, empty]);
  return { shown: game?.id ?? null, onPoint: setPointed };
}

// ---------- the page ----------

/** What was picked is still picked when the page opens again. */
let lastFilter: Kind = 'all';
const keepFilter = (filter: Kind) => {
  lastFilter = filter;
};

export function Games() {
  const { data, error } = useGames();
  const { hosted } = useSite();
  const username = usePlayer().data?.username;
  const jobs = useJobs();
  const [adding, setAdding] = useState(false);
  const newest = data?.games[0] ?? null;
  const other = useOthers(data !== null && newest === null).data?.games[0] ?? null;
  const board = useBoardOf(newest ?? other);

  if (!data) return <Page lead="Your games">{error ? <Failed onRetry={() => reload('games:first')}>{error}</Failed> : <Skeleton label="Loading your games" rows={6} />}</Page>;

  const fetching = jobs.find(({ kind }) => kind !== 'game') ?? null;
  const looking = newest !== null && jobs.some((job) => job.game_id === newest.id && isGoing(job));
  const ways: MenuItem[] = [
    ...(username ? [{ id: 'look', label: 'Look for new games', icon: 'refresh-cw', run: () => void refreshGames() } as const] : []),
    { id: 'paste', label: 'Paste a game', icon: 'clipboard-paste', run: () => setAdding(true) },
  ];
  const { lead, about } = newest ? leadOf(newest) : { lead: 'No games yet.', about: hosted ? 'Play one, and we go through it together.' : 'Play one, or bring yours.' };
  const lookNow = (game: GameSummary) => {
    void startJob({ kind: 'game', game: game.id }, rowOf(game).title);
    openGame(game);
  };
  const main = !newest ? (
    <Btn look="ink" onClick={() => playStockfish()}>Play now</Btn>
  ) : newest.analysed || looking || hosted ? (
    <Btn look="ink" onClick={() => openGame(newest)}>Go through it</Btn>
  ) : (
    <Btn look="ink" onClick={() => lookNow(newest)}>Look at it now</Btn>
  );
  return (
    <>
      <Page
        lead={lead}
        about={about}
        acts={
          <>
            {main}
            {/* The hosted copy has no computer that could fetch or analyse one. */}
            {hosted ? null : (
              <MenuBtn title="Add games" items={ways} bare className="btn bare">
                <Icon name="plus" />
                <span>Add games</span>
              </MenuBtn>
            )}
          </>
        }
      >
        {fetching ? <Fetching key={`${fetching.id} ${fetching.step}`} job={fetching} /> : null}
        {newest || other ? <List jobs={jobs} first={newest ? lastFilter : 'others'} {...board} /> : null}
      </Page>
      {adding ? <AddGame onClose={() => setAdding(false)} /> : null}
    </>
  );
}

/** What is being fetched or analysed. How long it takes is only said once this computer has shown it. */
function Fetching({ job }: { readonly job: Job }) {
  const mark: Mark = { at: Date.parse(job.updated_at), done: job.done };
  const [first] = useState(mark);
  if (job.status === 'failed') return <Failed onRetry={() => void startJob(job.kind === 'first' ? { kind: 'first' } : { kind: 'refresh', days: 7 })}>{job.error ?? 'New games could not be fetched.'}</Failed>;
  return <Notice>{[jobWords(job), timeLeft(first, mark, job.total)].filter(Boolean).join(', ')}</Notice>;
}

// ---------- the list ----------

const TYPING_MS = 250;

function List({ jobs, first, shown: current, onPoint }: {
  readonly jobs: readonly Job[];
  /** What it begins with. */
  readonly first: Kind;
  /** The game that is on the board. */
  readonly shown: string | null;
  readonly onPoint: (game: GameSummary) => void;
}) {
  const [filter, setFilter] = useState(first);
  /** What is typed; null while nobody looks for anything. */
  const [typed, setTyped] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const asked: Asked = { filter, words };
  const { data, error, loading } = useGameList(asked);
  // The last list stays until the next one is here.
  const [kept, setKept] = useState<GameList | null>(null);
  if (data && data !== kept) setKept(data);
  const colorOf = useThreadColors();
  const opener = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setWords(typed?.trim() ?? ''), typed ? TYPING_MS : 0);
    return () => clearTimeout(timer);
  }, [typed]);

  const pick = (next: Kind) => {
    keepFilter(next);
    setFilter(next);
  };
  const leave = () => {
    setTyped(null);
    opener.current?.querySelector('button')?.focus();
  };
  const everything = () => {
    pick('all');
    setTyped(null);
  };
  const list = data ?? kept;
  const count = data?.total.toLocaleString('en');
  const finders = (
    <div className="finders" ref={opener}>
      <IconBtn icon="search" size={16} label="Find a game" on={typed !== null} onClick={() => (typed === null ? setTyped('') : leave())} />
      <Filter title="Which games" items={FILTERS.map(({ value, label, head }) => ({ id: value, label, head, on: value === filter, run: () => pick(value) }))}>
        {filterName(filter)}
        {filter !== 'all' && words === '' && count ? `, ${count}` : null}
      </Filter>
    </div>
  );
  const parts = list ? sectionsOf(list.games, new Date()) : [];
  return (
    <>
      {typed === null ? null : (
        <div className="find">
          <Field
            label="Find a game"
            bare
            autoFocus
            placeholder="An opponent or an opening"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              event.stopPropagation();
              event.preventDefault();
              leave();
            }}
            action={
              <>
                <small role="status">{words && count ? `${count} found` : ''}</small>
                <IconBtn icon="x" size={16} label="Close" onClick={leave} />
              </>
            }
          />
        </div>
      )}
      {error && !data ? (
        <Section title="Your games" filter={finders}>
          <Failed onRetry={() => reload(listKey(asked))}>{error}</Failed>
        </Section>
      ) : !list ? (
        <Section title="Your games" filter={finders}>
          <Skeleton label="Loading your games" rows={6} />
        </Section>
      ) : parts.length === 0 ? (
        <Section title="Your games" filter={finders}>
          <Blank title={filter === 'others' && words === '' ? 'You have kept no games of others.' : 'Nothing fits that.'} action={<Btn look="quiet" onClick={everything}>All games</Btn>} />
        </Section>
      ) : (
        <div className={`games${data ? '' : ' old'}`} aria-busy={!data || undefined}>
          {parts.map((part, index) => (
            <Dated
              key={part.title}
              part={part}
              filter={index === 0 ? finders : undefined}
              current={part.games.some(({ game }) => game.id === current) ? current : null}
              colorOf={colorOf}
              jobs={jobs}
              whole={words !== ''}
              onPoint={onPoint}
            />
          ))}
          {data && data.games.length < data.total ? <More key={`${filter} ${words} ${data.games.length}`} asked={asked} ready={!loading} /> : null}
        </div>
      )}
    </>
  );
}

function Dated({ part, filter, current, colorOf, jobs, whole, onPoint }: {
  readonly part: Part<GameSummary>;
  readonly filter: ReactNode;
  readonly current: string | null;
  readonly colorOf: (kind: Subject['kind'], id: string) => ThreadColor | null;
  readonly jobs: readonly Job[];
  /** Something was looked for, and what was found can be in the line of an opening. */
  readonly whole: boolean;
  readonly onPoint: (game: GameSummary) => void;
}) {
  const rows = part.games.map(({ game, end }) => {
    const { title, detail } = rowOf(game, whole);
    const job = jobs.find((one) => one.game_id === game.id && isGoing(one));
    return {
      id: game.id,
      fen: game.board?.fen,
      flip: game.board?.orientation === 'black',
      color: colorOf('game', game.id),
      title,
      // Once its review is there, that says more than what is still done.
      detail: job && !job.ready ? jobWords(job) : detail,
      end,
      current: game.id === current,
      onClick: () => openGame(game),
    };
  });
  const point = (id: string) => {
    const found = part.games.find(({ game }) => game.id === id);
    if (found) onPoint(found.game);
  };
  return (
    <Section title={part.title} filter={filter}>
      <Rows label={part.title} rows={rows} onPoint={point} />
    </Section>
  );
}

/** Starts to load before the end of the list is in sight. */
const AHEAD = '800px';

/** The games after these. They come by themselves when the end is near, and by a press. */
function More({ asked, ready }: { readonly asked: Asked; readonly ready: boolean }) {
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const place = useRef<HTMLDivElement>(null);
  const load = async () => {
    setState('loading');
    try {
      await moreGames(asked);
      setState('idle');
    } catch {
      setState('failed');
    }
  };
  useEffect(() => {
    if (!ready || state !== 'idle') return undefined;
    const near = new IntersectionObserver((seen) => seen.some((one) => one.isIntersecting) && void load(), { root: place.current!.closest('.scroll'), rootMargin: AHEAD });
    near.observe(place.current!);
    return () => near.disconnect();
    // Which games they are after is in its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, state]);
  return (
    <div className="after" ref={place}>
      {state === 'failed' ? <small>The next games did not come. </small> : null}
      <Btn look="quiet" busy={state === 'loading'} onClick={() => void load()}>{state === 'failed' ? 'Try again' : 'Show more'}</Btn>
    </div>
  );
}
