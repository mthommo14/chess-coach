import { useState, type ReactNode } from 'react';

import { api } from '@/api/client';
import type { GameOutcome, GamesPage, GameSummary, Job } from '@/api/types';

import { howText, OUTCOME, plural, timeControlText, verdictLine, whenText, type Verdict } from './format';
import { isGoing, startJob, useJobs } from './jobs';
import { reload, useResource } from './resource';
import { navigate } from './route';
import { Blank, Btn, Choice, Meter, Skeleton } from './ui';

const PAGE = 25;
type Filter = 'all' | GameOutcome;
const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'won', label: 'Wins' },
  { value: 'lost', label: 'Losses' },
  { value: 'drew', label: 'Draws' },
] as const;

const pageKey = (filter: Filter, page: number) => `games:${filter}:${page}`;
const loadPage = (filter: Filter, page: number) => () =>
  api.games({ limit: PAGE, offset: page * PAGE, ...(filter === 'all' ? {} : { outcome: filter }) });
const checkForGames = () => void startJob({ kind: 'refresh', days: 7 });

// Kept while other screens show, so coming back lands where the player left.
let lastFilter: Filter = 'all';
let lastPages = 1;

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
  const { data, error } = useResource(pageKey(filter, 0), loadPage(filter, 0));
  const jobs = useJobs();
  const refresh = jobs.find((job) => job.kind === 'refresh');
  const checking = refresh !== undefined && isGoing(refresh);
  const empty = data?.total === 0 && filter === 'all';
  const check = (
    <Btn look="primary" busy={checking} onClick={checkForGames}>
      {checking ? 'Checking' : 'Check for new games'}
    </Btn>
  );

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
        ) : (
          <>
            <div className="game-row game-labels" aria-hidden>
              <span>Opponent</span>
              <span>Result</span>
              <span>Opening</span>
              <span>Verdict</span>
              <span>Accuracy</span>
            </div>
            <div className="game-list">
              {data ? (
                Array.from({ length: pages }, (_, page) => <GameRows key={page} filter={filter} page={page} jobs={jobs} />)
              ) : (
                <LoadingRows count={8} />
              )}
            </div>
          </>
        )}
        {data && data.total > pages * PAGE ? (
          <div className="row">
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

function GameRows(props: { readonly filter: Filter; readonly page: number; readonly jobs: readonly Job[] }) {
  const key = pageKey(props.filter, props.page);
  const found = useResource<GamesPage>(key, loadPage(props.filter, props.page));
  if (found.data) return found.data.games.map((game) => <GameRow key={game.id} game={game} job={props.jobs.find((job) => job.game_id === game.id) ?? null} />);
  if (!found.error) return <LoadingRows count={4} />;
  return (
    <div className="notice notice-bad" role="alert">
      <span>{found.error}</span>
      <Btn look="link" onClick={() => reload(key)}>
        Try again
      </Btn>
    </div>
  );
}

/** One game. An analysed one opens its review from anywhere on the row; any other has a button to analyse it. */
function GameRow({ game, job }: { readonly game: GameSummary; readonly job: Job | null }) {
  const opponent = game.color === 'white' ? 'black' : 'white';
  const about = (
    <>
      <span>
        <span className="game-name">
          <i className={`stone stone-${opponent}`} />
          <b className="clip" title={game.opponent}>
            {game.opponent}
          </b>
          {game.opponent_rating}
        </span>
        <small>
          <time dateTime={game.ended_at}>{whenText(game.ended_at)}</time>
        </small>
      </span>
      <span>
        <b className={{ won: 'good', lost: 'bad', drew: '' }[game.outcome]}>{OUTCOME[game.outcome]}</b>
        <small>{howText(game.how)}</small>
      </span>
      <span>
        <b className="clamp-2" title={game.opening ?? undefined}>
          {game.opening ?? 'Unknown opening'}
        </b>
        <small className="bits">
          <span>{game.color === 'white' ? 'White' : 'Black'}</span>
          <span>{timeControlText(game.time_control)}</span>
        </small>
      </span>
    </>
  );
  if (game.analysed) {
    return (
      <button type="button" className="game-row" onClick={() => navigate({ view: 'review', game: game.id })}>
        {about}
        {game.verdict ? <VerdictCell verdict={verdictLine(game.verdict)} /> : <span />}
        <b>{game.accuracy === null ? '' : `${game.accuracy.toFixed(1)}%`}</b>
      </button>
    );
  }
  const going = job !== null && isGoing(job);
  return (
    <div className="game-row">
      {about}
      {job ? <JobLine job={job} /> : <span className="muted">Not analysed yet</span>}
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

/** How the game went, and how much of a win chance the deciding move gave away. */
function VerdictCell({ verdict }: { readonly verdict: Verdict }) {
  const { head, text, turn } = verdict;
  return (
    <span>
      <span className="game-verdict">{head}</span>
      {turn ? (
        <span className={`turn-bar ${turn.mine ? 'turn-mine' : ''}`} aria-hidden>
          <i style={{ width: `${Math.min(turn.from, turn.to)}%` }} />
          <i style={{ width: `${Math.abs(turn.from - turn.to)}%` }} />
        </span>
      ) : null}
      <small>{text}</small>
    </span>
  );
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
function LoadingRows({ count }: { readonly count: number }): ReactNode {
  return (
    <div role="status" aria-label="Loading your games">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="game-row">
          <Skeleton width="80%" />
          <Skeleton width="60%" />
          <Skeleton width="75%" />
          <Skeleton width="85%" />
          <span />
        </div>
      ))}
    </div>
  );
}
