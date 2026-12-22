import { useState } from 'react';

import { api } from '@/api/client';
import type { ProgressReport } from '@/api/types';
import { formatPerthDate } from '@/lib/time';

import { Catalog } from './Catalog';
import { analysisTime, moreToAnalyse } from './coverage';
import { clockText, plural } from './format';
import { refreshGames, useNewestGames } from './games';
import { Icon } from './Icon';
import { useJobs } from './jobs';
import { RefreshNote } from './RefreshNote';
import { reload, useResource } from './resource';
import { navigate } from './route';
import { usePractise } from './training';
import { Bits, Blank, Btn, Meter, Notice, Skeleton } from './ui';

const SHOWN = 6;

export function ProgressScreen() {
  const { data, error } = useResource('progress', () => api.progress());
  const retry = (
    <Btn look="outline" icon="rotate-ccw" onClick={() => reload('progress')}>
      Try again
    </Btn>
  );
  return (
    <Catalog
      title="Progress"
      detail={
        data ? (
          <Bits>
            <span>{plural(data.analysed_games, 'analysed game')}</span>
            {data.through ? <span>Through {formatPerthDate(data.through)}</span> : null}
          </Bits>
        ) : null
      }
      dockTitle="Goals"
      dock={data ? <Goals report={data} /> : <div className="panel">{error ? null : <Skeleton lines={5} width="80%" />}</div>}
    >
      {error && data ? (
        <Notice tone="error" action={retry}>
          Couldn’t update your progress. {error}
        </Notice>
      ) : null}
      {data && data.analysed_games > 0 ? (
        <Mistakes report={data} />
      ) : data ? (
        <>
          <Blank title="No analysed games yet" detail="Analyse a game or two and this page fills in." />
          <Coverage report={data} />
        </>
      ) : error ? (
        <Blank alert title="Couldn’t load your progress" detail={error} action={retry} />
      ) : (
        <div role="status" aria-label="Loading your progress">
          <div className="intro">
            <h2>Recurring mistakes</h2>
          </div>
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="pattern">
              <span />
              <Skeleton lines={3} width="60%" />
            </div>
          ))}
        </div>
      )}
    </Catalog>
  );
}

/** Why the page rests on so few games, and the way to more. */
function Coverage({ report }: { readonly report: ProgressReport }) {
  const { data } = useNewestGames();
  const [opened] = useState(Date.now);
  const refresh = useJobs().find((job) => job.kind === 'refresh');
  const [starting, setStarting] = useState(false);
  const { analysed_games: analysed, games_needed: needed } = report;
  const more = data && moreToAnalyse(data.games, analysed, needed, opened);
  if (!refresh && !more) return null;
  const start = (days: number) => {
    setStarting(true);
    void refreshGames(days).then(() => setStarting(false));
  };
  return (
    <div className="coverage">
      {refresh ? (
        <RefreshNote job={refresh} />
      ) : (
        <Notice action={<Btn look="outline" icon="crosshair" busy={starting} onClick={() => start(more!.days)}>{`Analyse ${more!.games} more`}</Btn>}>
          <p>{`${analysed.toLocaleString('en')} of your ${data!.total.toLocaleString('en')} rapid games are analysed, newest first, because each takes Stockfish about a minute.`}</p>
          <small>{`${more!.days === 1 ? 'The last day' : `The last ${more!.days} days`} would take ${analysisTime(more!.games)}. You can carry on meanwhile.`}</small>
        </Notice>
      )}
    </div>
  );
}

/** What keeps going wrong, the most costly first. */
function Mistakes({ report }: { readonly report: ProgressReport }) {
  const { making, practise } = usePractise();
  const [all, setAll] = useState(false);
  const { mistakes, analysed_games: sample } = report;
  if (mistakes.length === 0) return <Blank title="No recurring mistakes" detail={`None found in ${plural(sample, 'game')}.`} />;
  return (
    <>
      <div className="intro">
        <h2>Recurring mistakes</h2>
        <p>{(sample < report.games_needed && report.note) || 'The most costly first. A game can show more than one.'}</p>
      </div>
      <Coverage report={report} />
      <small>Share of the winning chances you gave away</small>
      {mistakes.slice(0, all ? undefined : SHOWN).map((one) => (
        <div key={one.pattern} className="pattern">
          <span className="percent">{Math.round(one.share_of_loss * 100)}%</span>
          <div>
            <h3>{one.title}</h3>
            <p>{one.meaning}</p>
            <small>{`${plural(one.count, 'time')} in ${one.games} of ${sample} games`}</small>
          </div>
          <Btn icon="puzzle" busy={making === one.pattern} disabled={making !== null} onClick={() => practise(one.pattern)} aria-label={`Practise: ${one.title}`}>
            Practise
          </Btn>
        </div>
      ))}
      {mistakes.length > SHOWN ? (
        <Btn icon={all ? 'chevron-up' : 'chevron-down'} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${mistakes.length}`}
        </Btn>
      ) : null}
    </>
  );
}

function Goals({ report }: { readonly report: ProgressReport }) {
  const { clock, goals, checks, stories } = report;
  return (
    <div className="panel">
      <div className="intro">
        <h3 className="row">
          <Icon name="clock" />
          {clockText(clock.seconds)} left at move {clock.move}
        </h3>
        {clock.eligible === 0 ? (
          <p>No 10 + 0 game has reached move {clock.move} with a clock yet.</p>
        ) : (
          <>
            <div className="big">
              {clock.met} <span className="muted">of {clock.eligible}</span>
            </div>
            <small>10 + 0 games that reached move {clock.move}. Shorter games are left out.</small>
          </>
        )}
      </div>
      {goals.length > 0 ? (
        <section className="group">
          <h3>Set with your coach</h3>
          {goals.map((goal) => (
            <p key={goal.id}>
              {goal.text}
              {goal.outcome ? <small> {goal.outcome}</small> : null}
            </p>
          ))}
        </section>
      ) : null}
      <section className="group">
        <h3>Before every move</h3>
        <ol>
          <li>What did their move change?</li>
          <li>What checks and captures do you have?</li>
          <li>Is the square you’re moving to safe?</li>
        </ol>
        <Btn look="primary" icon="library" onClick={() => navigate({ view: 'games' })}>
          Review a game
        </Btn>
      </section>
      {checks.length > 0 ? (
        <section className="group">
          <h3>What the coach will check next time</h3>
          {checks.map((check) => (
            <p key={check.id}>{check.text}</p>
          ))}
        </section>
      ) : null}
      {stories.length > 0 ? (
        <section className="group">
          <h3>How your games went</h3>
          <ul>
            {stories.map((one) => (
              <li key={one.story} className="story between">
                <span>{one.title}</span>
                <b>{one.games}</b>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Trend report={report} />
    </div>
  );
}

/** The most costly mistake in the last games beside the ones before, once there are enough of both. */
function Trend({ report }: { readonly report: ProgressReport }) {
  const { trend, games_needed: needed } = report;
  if (!trend) return null;
  const { recent, previous } = trend;
  return (
    <section className="group">
      <h3>Is it changing?</h3>
      <p>{trend.title}: how many of your games had it.</p>
      {recent === null ? (
        <>
          <Meter value={trend.analysed} of={needed} label={`${trend.analysed} of ${needed} games analysed`} />
          <small>
            {trend.analysed} of {needed} games analysed. A change needs two groups of {needed} to compare.
          </small>
        </>
      ) : (
        <>
          <div className="big">
            {recent.affected} <span className="muted">of {recent.games}</span>
          </div>
          <small>
            {previous === null
              ? `In your last ${recent.games} games. Waiting for a second group of ${needed} to compare with.`
              : `In your last ${recent.games} games, and ${previous.affected} of the ${previous.games} before that. The difference could be chance.`}
          </small>
        </>
      )}
    </section>
  );
}
