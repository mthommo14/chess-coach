import { useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { ProgressReport } from '@/api/types';
import { usePractice } from '@/features/practice/PracticeProvider';
import { formatPerthDate } from '@/lib/time';

import { Catalog } from './Catalog';
import { clockText, plural } from './format';
import { invalidate, reload, useResource } from './resource';
import { navigate } from './route';
import { showToast } from './toast';
import { Blank, Btn, Meter, Skeleton } from './ui';

const SHOWN = 6;

export function ProgressScreen() {
  const { data, error } = useResource('progress', () => api.progress());
  const retry = (
    <Btn look={data ? 'link' : 'primary'} onClick={() => reload('progress')}>
      Try again
    </Btn>
  );
  return (
    <Catalog
      title="Progress"
      detail={
        data ? (
          <span className="bits">
            <span>{plural(data.analysed_games, 'analysed game')}</span>
            {data.through ? <span>Through {formatPerthDate(data.through)}</span> : null}
          </span>
        ) : null
      }
      dockTitle="Goals"
      dock={data ? <Goals report={data} /> : <div className="dock-body">{error ? null : <Skeleton lines={5} width="80%" />}</div>}
    >
      {error && data ? (
        <div className="notice" role="alert">
          <span>Couldn’t update your progress. {error}</span>
          {retry}
        </div>
      ) : null}
      {data && data.analysed_games > 0 ? (
        <Mistakes report={data} />
      ) : data ? (
        <Blank title="No analysed games yet" detail="Analyse a game or two and this page fills in." />
      ) : error ? (
        <Blank alert title="Couldn’t load your progress" detail={error} action={retry} />
      ) : (
        <div role="status" aria-label="Loading your progress">
          <h2>Recurring mistakes</h2>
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

/** What keeps going wrong, the most costly first. */
function Mistakes({ report }: { readonly report: ProgressReport }) {
  const practice = usePractice();
  const [making, setMaking] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const { mistakes, analysed_games: sample } = report;
  const practise = (pattern: string) => {
    setMaking(pattern);
    api.makeTrainingSet({ count: 10, pattern, source: 'mix' }).then(
      (set) => {
        invalidate('sets');
        practice.openSet(set.id);
        navigate({ view: 'solve', set: set.id });
      },
      (caught: unknown) => {
        setMaking(null);
        showToast(caught instanceof ApiError ? caught.message : 'The set could not be made.', 'error');
      },
    );
  };
  if (mistakes.length === 0) return <Blank title="No recurring mistakes" detail={`None found in ${plural(sample, 'game')}.`} />;
  return (
    <>
      <h2>Recurring mistakes</h2>
      <p className="pattern-note">{(sample < report.games_needed && report.note) || 'The most costly first. A game can show more than one.'}</p>
      <small>Share of the winning chances you gave away</small>
      {mistakes.slice(0, all ? undefined : SHOWN).map((one) => (
        <div key={one.pattern} className="pattern">
          <strong>{Math.round(one.share_of_loss * 100)}%</strong>
          <div>
            <h3>{one.title}</h3>
            <p>{one.meaning}</p>
            <small>{`${plural(one.count, 'time')} in ${one.games} of ${sample} games`}</small>
          </div>
          <Btn look="link" busy={making === one.pattern} disabled={making !== null} onClick={() => practise(one.pattern)} aria-label={`Practise: ${one.title}`}>
            Practise
          </Btn>
        </div>
      ))}
      {mistakes.length > SHOWN ? (
        <Btn look="link" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${mistakes.length}`}
        </Btn>
      ) : null}
    </>
  );
}

function Goals({ report }: { readonly report: ProgressReport }) {
  const { clock, goals, checks, stories } = report;
  return (
    <div className="dock-body stack">
      <div>
        <h3>
          {clockText(clock.seconds)} left at move {clock.move}
        </h3>
        {clock.eligible === 0 ? (
          <p className="muted">No 10 + 0 game has reached move {clock.move} with a clock yet.</p>
        ) : (
          <>
            <p className="big">
              {clock.met} of {clock.eligible}
            </p>
            <small>10 + 0 games that reached move {clock.move}. Shorter games are left out.</small>
          </>
        )}
      </div>
      {goals.map((goal) => (
        <div key={goal.id}>
          <h3>{goal.text}</h3>
          <small>{goal.outcome ?? 'Set with your coach'}</small>
        </div>
      ))}
      <div>
        <h3>Before every move</h3>
        <ol>
          <li>What did their move change?</li>
          <li>What checks and captures do you have?</li>
          <li>Is the square you’re moving to safe?</li>
        </ol>
      </div>
      {checks.length > 0 ? (
        <div>
          <h3>What the coach will check next time</h3>
          {checks.map((check) => (
            <p key={check.id}>{check.text}</p>
          ))}
        </div>
      ) : null}
      <Btn look="primary" onClick={() => navigate({ view: 'games' })}>
        Review a game
      </Btn>
      {stories.length > 0 ? (
        <div>
          <h2>How your games went</h2>
          <ul>
            {stories.map((one) => (
              <li key={one.story} className="between">
                <span>{one.title}</span>
                <b>{one.games}</b>
              </li>
            ))}
          </ul>
        </div>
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
    <div>
      <h2>Is it changing?</h2>
      <p className="muted">Games where you {trend.title.charAt(0).toLowerCase() + trend.title.slice(1)}.</p>
      {recent === null ? (
        <div className="field trend">
          <Meter value={trend.analysed} of={needed} label={`${trend.analysed} of ${needed} games analysed`} />
          <small>
            {trend.analysed} of {needed} games analysed. A change needs two groups of {needed} to compare.
          </small>
        </div>
      ) : (
        <>
          <p className="big">
            {recent.affected} of {recent.games}
          </p>
          <small>
            {previous === null
              ? `In your last ${recent.games} games. Waiting for a second group of ${needed} to compare with.`
              : `In your last ${recent.games} games, and ${previous.affected} of the ${previous.games} before that. The difference could be chance.`}
          </small>
        </>
      )}
    </div>
  );
}
