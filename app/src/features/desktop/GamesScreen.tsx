import { useEffect, useState } from 'react';

import { api } from '@/api/client';
import type { GameSummary, Job } from '@/api/types';
import { formatPerthTime } from '@/lib/time';

import { Diagram } from './Catalog';
import { dayText, familyOf, howText, OUTCOME, plural, splitVerdict, tallyText, whenText } from './format';
import { checkForGames, PAGE, pageKey, useGame, useGames, type Filter } from './games';
import { isGoing, startJob, useJobs } from './jobs';
import { reload, useResource } from './resource';
import { positions } from './reviewModel';
import { navigate } from './route';
import { Blank, Btn, Choice, Meter, Skeleton } from './ui';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'won', label: 'Wins' },
  { value: 'lost', label: 'Losses' },
  { value: 'drew', label: 'Draws' },
] as const;

// Kept while other screens show, so coming back lands where the player left.
let lastFilter: Filter = 'all';
let lastPages = 1;
let lastOpened: string | null = null;

const review = (game: GameSummary) => {
  lastOpened = game.id;
  navigate({ view: 'review', game: game.id });
};

export function GamesScreen() {
  const [filter, setFilterState] = useState<Filter>(lastFilter);
  const [pages, setPagesState] = useState(lastPages);
  const setPages = (count: number) => {
    lastPages = count;
    setPagesState(count);
  };
  const setFilter = (next: Filter) => {
    lastFilter = next;
    setFilterState(next);
    setPages(1);
  };
  const { data, error } = useGames(filter, 0);
  const jobs = useJobs();
  const refresh = jobs.find((job) => job.kind === 'refresh');
  const checking = refresh !== undefined && isGoing(refresh);
  const empty = data?.total === 0 && filter === 'all';
  const check = (
    <Btn look={empty ? 'primary' : 'secondary'} busy={checking} onClick={checkForGames}>
      {checking ? 'Checking' : 'Check for new games'}
    </Btn>
  );
  const latest = data?.games.find((game) => game.analysed) ?? null;

  // Back from a review: the game that was opened has the focus again.
  const ready = data !== null;
  useEffect(() => {
    if (!ready || lastOpened === null) return;
    document.querySelector<HTMLElement>(`[data-game="${lastOpened}"]`)?.focus({ preventScroll: true });
    lastOpened = null;
  }, [ready]);

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-head">
          <h1 tabIndex={-1}>Games</h1>
          {empty ? null : check}
        </div>
        {refresh ? <RefreshNote job={refresh} /> : null}
        {empty ? null : (
          <div className="between filters">
            <Choice label="Show games" value={filter} options={FILTERS} onChange={setFilter} />
            <small className="bits">
              {data ? <span>{plural(data.total, 'rapid game')}</span> : null}
              <span>Perth time</span>
              {data?.fetched_at ? <span>Checked {lower(whenText(data.fetched_at))}</span> : null}
            </small>
          </div>
        )}
        {error && !data ? (
          <Blank alert title="Couldn’t load your games" detail={error} action={<Btn onClick={() => reload(pageKey(filter, 0))}>Try again</Btn>} />
        ) : empty ? (
          <Blank title="No games yet" detail="Check for games played in the last seven days." action={check} />
        ) : data?.total === 0 ? (
          <Blank title="No games match" detail="Nothing with that result yet." action={<Btn onClick={() => setFilter('all')}>Show all</Btn>} />
        ) : data ? (
          <>
            {latest ? <LatestGame key={latest.id} game={latest} title={latest === data.games[0] ? LATEST[filter] : 'Latest analysed'} /> : null}
            {Array.from({ length: pages }, (_, page) => (
              <Days key={page} filter={filter} page={page} without={latest?.id ?? null} jobs={jobs} />
            ))}
          </>
        ) : (
          <div role="status" aria-label="Loading your games">
            <div className="latest">
              <Diagram />
              <Skeleton lines={4} width="60%" />
            </div>
            <LoadingRows count={5} />
          </div>
        )}
        {data && data.total > pages * PAGE ? (
          <div className="row more">
            <Btn look="link" onClick={() => setPages(pages + 1)}>
              Show more
            </Btn>
            <small>
              {pages * PAGE} of {data.total.toLocaleString('en')}
            </small>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function RefreshNote({ job }: { readonly job: Job }) {
  if (job.status === 'failed') {
    return (
      <div className="notice notice-bad" role="alert">
        <span>{job.error ?? 'Checking for new games did not finish.'}</span>
        <Btn look="link" onClick={checkForGames}>
          Try again
        </Btn>
      </div>
    );
  }
  return (
    <div className="notice" role="status">
      <span>
        {job.step ?? 'Waiting to start'}
        {job.total > 0 ? `, ${job.done} of ${job.total}` : ''}
      </span>
      {job.total > 0 ? <Meter value={job.done} of={job.total} label={`${job.done} of ${job.total} games`} /> : null}
    </div>
  );
}

const LATEST: Record<Filter, string> = { all: 'Latest game', won: 'Latest win', lost: 'Latest loss', drew: 'Latest draw' };

/** The newest analysed game, with the position it turned on. */
function LatestGame({ game, title }: { readonly game: GameSummary; readonly title: string }) {
  const { data } = useGame(game.id);
  const turning = data?.report?.turning_ply ?? data?.moves.length ?? 0;
  const position = data ? positions(data.moves)[turning] : undefined;
  const { head, rest } = splitVerdict(game.verdict ?? '');
  return (
    <div className="latest">
      <Diagram fen={position?.fen} lastMove={position?.lastMove} orientation={game.color} />
      <div className="latest-text">
        <small>
          {title}, <time dateTime={game.ended_at}>{lower(whenText(game.ended_at))}</time>
        </small>
        <h2>{head}</h2>
        <p>{`${OUTCOME[game.outcome]} against ${game.opponent}${game.opponent_rating ? ` (${game.opponent_rating})` : ''}${game.how ? `, ${howText(game.how)}` : ''}. ${rest}`}</p>
        <Btn look="primary" data-game={game.id} onClick={() => review(game)}>
          Review this game
        </Btn>
      </div>
      {game.accuracy === null ? null : (
        <div className="latest-accuracy">
          <small>Accuracy</small>
          <b className="big">{game.accuracy.toFixed(1)}</b>
          {game.opponent_accuracy === null ? null : <small>They had {game.opponent_accuracy.toFixed(1)}</small>}
        </div>
      )}
    </div>
  );
}

/** One page of games, the ones of a day together. */
function Days(props: { readonly filter: Filter; readonly page: number; readonly without: string | null; readonly jobs: readonly Job[] }) {
  const { filter, page, without } = props;
  const found = useGames(filter, page);
  const before = useGames(filter, page === 0 ? null : page - 1).data?.games.at(-1);
  if (!found.data) {
    if (!found.error) return <LoadingRows count={4} />;
    return (
      <div className="notice notice-bad" role="alert">
        <span>{found.error}</span>
        <Btn look="link" onClick={() => reload(pageKey(filter, page))}>
          Try again
        </Btn>
      </div>
    );
  }
  const days = Map.groupBy(found.data.games, (game) => dayText(game.ended_at));
  const names = [...days.keys()];
  const goesOn = found.data.total > (page + 1) * PAGE;
  return names.map((day) => {
    const games = days.get(day)!;
    const rows = games.filter((game) => game.id !== without);
    const continued = before !== undefined && dayText(before.ended_at) === day;
    // The rest of the day may be on the next page, and then there is no telling how it went.
    const whole = !continued && !(goesOn && day === names.at(-1));
    if (rows.length === 0) return null;
    return (
      <section key={day} className="day" aria-label={day}>
        <div className="day-name">
          {continued ? null : <h3>{day}</h3>}
          {whole ? <small>{tallyText(games)}</small> : null}
        </div>
        <div className="day-games">
          {rows.map((game) => (
            <GameRow key={game.id} game={game} job={props.jobs.find((job) => job.game_id === game.id) ?? null} />
          ))}
        </div>
      </section>
    );
  });
}

/** One game. An analysed one opens its review from anywhere on the row; any other has a button to analyse it. */
function GameRow({ game, job }: { readonly game: GameSummary; readonly job: Job | null }) {
  const kinds = useKinds(game.patterns);
  const result = <b className={{ won: 'good', lost: 'bad', drew: 'muted' }[game.outcome]}>{OUTCOME[game.outcome]}</b>;
  const about = (
    <>
      <span>
        <span className="game-name">
          <i className={`stone stone-${game.color === 'white' ? 'black' : 'white'}`} />
          <b className="clip" title={game.opponent}>
            {game.opponent}
          </b>
          {game.opponent_rating}
        </span>
        <small>
          <time dateTime={game.ended_at}>{formatPerthTime(game.ended_at)}</time>
        </small>
      </span>
      <span className="clamp-2" title={game.opening ?? undefined}>
        {game.opening ? familyOf(game.opening) : 'Unknown opening'}
      </span>
    </>
  );
  if (game.analysed) {
    return (
      <button type="button" className="game-row" data-game={game.id} onClick={() => review(game)}>
        {result}
        <span>
          <span className="game-verdict">{splitVerdict(game.verdict ?? '').head}</span>
          <small className="clip">{kinds}</small>
        </span>
        {about}
        <span className="game-accuracy">
          <b>{game.accuracy?.toFixed(1)}</b>
          {game.opponent_accuracy === null ? null : <small>v {game.opponent_accuracy.toFixed(1)}</small>}
        </span>
      </button>
    );
  }
  const going = job !== null && isGoing(job);
  return (
    <div className="game-row">
      {result}
      {job ? <JobLine job={job} /> : <span className="muted">Not analysed yet</span>}
      {about}
      <Btn
        look="link"
        disabled={going}
        onClick={() => void startJob({ kind: 'game', game: game.id }, game.opponent)}
        aria-label={`Analyse the game against ${game.opponent}`}
      >
        {job?.status === 'queued' ? 'Queued' : going ? 'Analysing' : job ? 'Try again' : 'Analyse'}
      </Btn>
    </div>
  );
}

/** The two kinds of mistake in a game that cost the most overall, in words. */
function useKinds(patterns: readonly string[]): string {
  const { data } = useResource('progress', () => api.progress());
  // The report has the most costly first. A space keeps the line's height until it is here.
  const titles = (data?.mistakes ?? []).filter((one) => patterns.includes(one.pattern)).map((one) => one.title);
  const more = titles.length - 2;
  return `${titles.slice(0, 2).map((title, index) => (index === 0 ? title : lower(title))).join(', ')}${more > 0 ? ` and ${more} more` : ''}` || '\u00a0';
}

function JobLine({ job }: { readonly job: Job }) {
  if (job.status === 'failed') return <span className="bad clamp-2">{job.error ?? 'Analysis failed'}</span>;
  return (
    <span role="status">
      {job.status === 'queued' ? 'Waiting for the game before it' : (job.step ?? 'Analysing')}
      {job.total > 0 ? <Meter value={job.done} of={job.total} label={`${job.done} of ${job.total} moves`} /> : job.status === 'queued' ? null : <span className="meter meter-busy" />}
    </span>
  );
}

/** Rows of the same height and in the same columns as the games that will take their place. */
function LoadingRows({ count }: { readonly count: number }) {
  return (
    <div role="status" aria-label="Loading games">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="day">
          <Skeleton width="80%" />
          <div className="game-row">
            <span />
            <Skeleton width="60%" />
            <Skeleton width="80%" />
            <Skeleton lines={1} width="70%" />
            <span />
          </div>
        </div>
      ))}
    </div>
  );
}
