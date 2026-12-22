import { useState } from 'react';

import { api } from '@/api/client';
import type { GameOutcome, GamesPage, GameSummary, Job } from '@/api/types';

import { howText, OUTCOME, plural, timeControlText, verdictLine, whenText } from './format';
import { isGoing, startJob, useJobs } from './jobs';
import { reload, useResource } from './resource';
import { navigate } from './route';
import { Blank, Btn, Choice, Glyph, Meter, PageHead, Skeleton } from './ui';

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
  const first = useResource(pageKey(filter, 0), loadPage(filter, 0));
  const jobs = useJobs();
  const refresh = jobs.find((job) => job.kind === 'refresh');
  const data = first.data;

  return (
    <div className="page">
      <PageHead
        title="Games"
        detail={data ? `${plural(data.total, 'rapid game')} · Perth time${data.fetched_at ? ` · Checked ${lower(whenText(data.fetched_at))}` : ''}` : 'Rapid games · Perth time'}
      >
        <Choice
          label="Show games"
          value={filter}
          options={FILTERS}
          onChange={(next) => {
            lastFilter = next;
            setFilterState(next);
            setPages(1);
          }}
        />
        <Btn look="fill" icon="refresh" busy={refresh ? isGoing(refresh) : false} onClick={() => void startJob({ kind: 'refresh', days: 7 })}>
          {refresh && isGoing(refresh) ? 'Checking…' : 'Check for new games'}
        </Btn>
      </PageHead>
      {refresh ? <RefreshNote job={refresh} /> : null}
      {first.error && !data ? (
        <div className="box">
          <Blank
            alert
            title="Couldn’t load your games"
            detail={first.error}
            action={<Btn look="primary" icon="refresh" onClick={() => reload(pageKey(filter, 0))}>Try again</Btn>}
          />
        </div>
      ) : data && data.total === 0 ? (
        <div className="box">
          {filter === 'all' ? (
            <Blank
              title="No games yet"
              detail="Fetch your last week from Chess.com to start."
              action={<Btn look="primary" onClick={() => void startJob({ kind: 'refresh', days: 7 })}>Check for new games</Btn>}
            />
          ) : (
            <Blank title="No games match" detail="Nothing with that result yet." action={<Btn onClick={() => setFilterState('all')}>Show all</Btn>} />
          )}
        </div>
      ) : (
        <div className="box">
          <table className="games">
            <colgroup>
              <col style={{ width: '19%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '25%' }} />
              <col />
              <col style={{ width: '9%' }} />
              <col style={{ width: 128 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Opponent</th>
                <th scope="col">Result</th>
                <th scope="col">Opening</th>
                <th scope="col">Verdict</th>
                <th scope="col">Accuracy</th>
                <th scope="col">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            {data ? (
              Array.from({ length: pages }, (_, page) => <GameRows key={page} filter={filter} page={page} jobs={jobs} />)
            ) : (
              <LoadingRows count={6} />
            )}
          </table>
        </div>
      )}
      {data && data.total > pages * PAGE ? (
        <div className="row centre">
          <Btn look="outline" onClick={() => setPages(pages + 1)}>
            Show older games
          </Btn>
          <span className="small">
            {pages * PAGE} of {data.total.toLocaleString('en')}
          </span>
        </div>
      ) : null}
    </div>
  );
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function RefreshNote({ job }: { readonly job: Job }) {
  if (job.status === 'failed') {
    return (
      <div className="notice notice-bad" role="alert">
        <span>{job.error ?? 'Checking for new games did not finish.'}</span>
        <Btn look="outline" onClick={() => void startJob({ kind: 'refresh', days: 7 })}>
          Try again
        </Btn>
      </div>
    );
  }
  return (
    <div className="notice" role="status">
      <span>
        {job.step ?? 'Waiting to start'}
        {job.total > 0 ? ` · ${job.done} of ${job.total}` : ''}
      </span>
      {job.total > 0 ? <Meter value={job.done} of={job.total} label={`${job.done} of ${job.total} games`} /> : null}
    </div>
  );
}

function GameRows(props: { readonly filter: Filter; readonly page: number; readonly jobs: readonly Job[] }) {
  const found = useResource<GamesPage>(pageKey(props.filter, props.page), loadPage(props.filter, props.page));
  if (!found.data) {
    if (!found.error) return <LoadingRows count={4} />;
    return (
      <tbody>
        <tr>
          <td colSpan={6}>
            <div className="between">
              <span className="bad">{found.error}</span>
              <Btn look="outline" onClick={() => reload(pageKey(props.filter, props.page))}>
                Try again
              </Btn>
            </div>
          </td>
        </tr>
      </tbody>
    );
  }
  return (
    <tbody>
      {found.data.games.map((game) => (
        <GameRow key={game.id} game={game} job={props.jobs.find((job) => job.game_id === game.id) ?? null} />
      ))}
    </tbody>
  );
}

function GameRow({ game, job }: { readonly game: GameSummary; readonly job: Job | null }) {
  const going = job !== null && isGoing(job);
  const queued = job?.status === 'queued';
  const open = () => navigate({ view: 'review', game: game.id });
  const verdict = game.verdict ? verdictLine(game.verdict) : null;
  return (
    <tr
      className={game.analysed ? 'row-open' : ''}
      onClick={(event) => {
        // The whole row opens the review; the button in it does the same for the keyboard.
        if (game.analysed && !(event.target as HTMLElement).closest('button')) open();
      }}
    >
      <td>
        <b className="clip name">{game.opponent}</b>
        <small>
          <time dateTime={game.ended_at}>{whenText(game.ended_at)}</time>
        </small>
      </td>
      <td>
        <span className={`result result-${game.outcome}`}>{OUTCOME[game.outcome]}</span>
        <small className="clip">{howText(game.how)}</small>
      </td>
      <td>
        <span className="clamp-2" title={game.opening ?? undefined}>
          {game.opening ?? 'Unknown opening'}
        </span>
        <small>
          <i className={`stone stone-small${game.color === 'black' ? ' stone-black' : ''}`} />
          {game.color === 'white' ? 'White' : 'Black'} · {timeControlText(game.time_control)}
        </small>
      </td>
      <td>
        {verdict ? (
          <>
            <span className="verdict">{verdict.head}</span>
            {verdict.move ? <small>{verdict.move}</small> : null}
          </>
        ) : job ? (
          <JobLine job={job} />
        ) : (
          <span className="muted">Not analysed yet</span>
        )}
      </td>
      <td className="number">
        {game.accuracy === null ? <span className="muted">–</span> : <b>{game.accuracy.toFixed(1)}%</b>}
      </td>
      <td className="action">
        {game.analysed ? (
          <button type="button" className="btn btn-quiet row-action" onClick={open} aria-label={`Review the game against ${game.opponent}`}>
            <span className="btn-text">Review</span>
            <Glyph name="right" size={15} />
          </button>
        ) : (
          <Btn
            look="outline"
            busy={going && !queued}
            disabled={going}
            icon={queued ? 'clock' : undefined}
            onClick={() => void startJob({ kind: 'game', game: game.id }, game.opponent)}
            aria-label={`Analyse the game against ${game.opponent}`}
          >
            {queued ? 'Queued' : going ? 'Analysing' : job ? 'Try again' : 'Analyse'}
          </Btn>
        )}
      </td>
    </tr>
  );
}

function JobLine({ job }: { readonly job: Job }) {
  if (job.status === 'failed') return <span className="bad clamp-2">{job.error ?? 'Analysis failed'}</span>;
  return (
    <div className="job" role="status">
      <span>{job.status === 'queued' ? 'Waiting for the game before it' : (job.step ?? 'Analysing…')}</span>
      {job.total > 0 ? <Meter value={job.done} of={job.total} label="Progress" /> : job.status === 'queued' ? null : <div className="meter meter-busy" />}
    </div>
  );
}

function LoadingRows({ count }: { readonly count: number }) {
  return (
    <tbody aria-label="Loading your games">
      {Array.from({ length: count }, (_, index) => (
        <tr key={index}>
          <td><Skeleton width="70%" /></td>
          <td><Skeleton width="50%" /></td>
          <td><Skeleton width="75%" /></td>
          <td><Skeleton width="85%" /></td>
          <td><Skeleton lines={1} width="60%" /></td>
          <td />
        </tr>
      ))}
    </tbody>
  );
}
