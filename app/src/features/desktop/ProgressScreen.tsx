import { useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { ProgressReport } from '@/api/types';
import { usePractice } from '@/features/practice/PracticeProvider';
import { formatPerthDate } from '@/lib/time';

import { clockText, plural } from './format';
import { invalidate, reload, useResource } from './resource';
import { navigate } from './route';
import { showToast } from './toast';
import { Blank, Btn, Meter, PageHead, Skeleton } from './ui';

const SHOWN = 5;

export function ProgressScreen() {
  const { data, error } = useResource('progress', () => api.progress());
  if (!data) {
    return (
      <div className="page">
        <PageHead title="Progress" detail="What keeps going wrong, and what to check next" />
        {error ? (
          <div className="box">
            <Blank alert title="Couldn’t load your progress" detail={error} action={<Btn look="primary" icon="refresh" onClick={() => reload('progress')}>Try again</Btn>} />
          </div>
        ) : (
          <div className="split">
            <Skeleton lines={6} width="90%" />
            <Skeleton lines={5} width="80%" />
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="page">
      <PageHead
        title="Progress"
        detail={`${plural(data.analysed_games, 'analysed rapid game')}${data.through ? ` · Through ${formatPerthDate(data.through)}` : ''}`}
      />
      {error ? (
        <div className="notice notice-bad" role="alert">
          <span>Couldn’t update progress. {error}</span>
          <Btn look="outline" onClick={() => reload('progress')}>Try again</Btn>
        </div>
      ) : null}
      {data.analysed_games === 0 ? (
        <div className="box">
          <Blank title="No analysed games yet" detail="Analyse a game or two and this page fills in." action={<Btn look="primary" onClick={() => navigate({ view: 'games' })}>Open Games</Btn>} />
        </div>
      ) : (
        <div className="split report">
          <div className="stack">
            <Mistakes report={data} />
            <Trend report={data} />
          </div>
          <div className="stack">
            <Goals report={data} />
            <Stories report={data} />
          </div>
        </div>
      )}
    </div>
  );
}

function Mistakes({ report }: { readonly report: ProgressReport }) {
  const practice = usePractice();
  const [making, setMaking] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const { mistakes, analysed_games: sample } = report;
  const small = sample < report.games_needed;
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
  return (
    <section className="ruled">
      <h2>Recurring mistakes</h2>
      <p className="small">
        {small ? `${report.note ?? ''}` : 'Ordered by how much each one cost you. A game can show more than one.'}
      </p>
      {mistakes.length === 0 ? <p>No recurring mistakes found in these games.</p> : null}
      {mistakes.slice(0, all ? undefined : SHOWN).map((one) => (
        <div key={one.pattern} className="mistake">
          <div className="between">
            <div className="grow">
              <h3>{one.title}</h3>
              <p className="muted">{one.meaning}</p>
            </div>
            <Btn look="outline" busy={making === one.pattern} disabled={making !== null} onClick={() => practise(one.pattern)} aria-label={`Practise: ${one.title}`}>
              Practise
            </Btn>
          </div>
          <div className="mistake-bar">
            <Meter value={one.share_of_loss} of={1} label="Share of the winning chances you gave away" />
            <small>
              {Math.round(one.share_of_loss * 100)}% of the winning chances you gave away · {plural(one.count, 'time')}, in {one.games} of {sample} games
            </small>
          </div>
        </div>
      ))}
      {mistakes.length > SHOWN ? (
        <Btn look="link" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${mistakes.length}`}
        </Btn>
      ) : null}
    </section>
  );
}

function Trend({ report }: { readonly report: ProgressReport }) {
  const { trend, games_needed: needed } = report;
  if (!trend) return null;
  const { recent, previous } = trend;
  return (
    <section className="ruled">
      <h2>Is it changing?</h2>
      <p className="muted">Games where you {trend.title.charAt(0).toLowerCase() + trend.title.slice(1)}</p>
      {recent === null ? (
        <>
          <p className="big">Not enough games yet</p>
          <Meter value={trend.analysed} of={needed} label={`${trend.analysed} of ${needed} games analysed`} />
          <small>
            {trend.analysed} of {needed} games analysed. A change needs two groups of {needed} to compare.
          </small>
        </>
      ) : previous === null ? (
        <>
          <p className="big">
            {recent.affected} of {recent.games} games
          </p>
          <small>
            Waiting for a second group of {needed} games to compare with.
          </small>
        </>
      ) : (
        <>
          <p className="big">
            {recent.affected} of the last {recent.games} games
          </p>
          <p>
            {previous.affected} of the {previous.games} before that
          </p>
          <small>The difference could be chance.</small>
        </>
      )}
    </section>
  );
}

function Goals({ report }: { readonly report: ProgressReport }) {
  const { clock, goals, checks } = report;
  return (
    <section className="ruled">
      <h2>Goals</h2>
      <div className="goal">
        <h3>
          {clockText(clock.seconds)} left at move {clock.move}
        </h3>
        {clock.eligible === 0 ? (
          <p className="muted">No 10 + 0 game has reached move {clock.move} with a clock yet.</p>
        ) : (
          <>
            <Meter value={clock.met} of={clock.eligible} label={`${clock.met} of ${clock.eligible} games`} />
            <small>
              {clock.met} of the {clock.eligible} games at 10 + 0 that got to move {clock.move}. Shorter games are left out.
            </small>
          </>
        )}
      </div>
      {goals.map((goal) => (
        <div key={goal.id} className="goal">
          <h3>{goal.text}</h3>
          <small>{goal.outcome ?? 'Set with your coach'}</small>
        </div>
      ))}
      <div className="goal">
        <h3>Before every move</h3>
        <ol>
          <li>What did their move change?</li>
          <li>What checks and captures do you have?</li>
          <li>Is the square you’re moving to safe?</li>
        </ol>
      </div>
      {checks.length > 0 ? (
        <div className="goal">
          <h3>What the coach will check next time</h3>
          {checks.map((check) => (
            <p key={check.id}>{check.text}</p>
          ))}
        </div>
      ) : null}
      <Btn iconEnd="next" onClick={() => navigate({ view: 'games' })}>
        Review a game
      </Btn>
    </section>
  );
}

function Stories({ report }: { readonly report: ProgressReport }) {
  if (report.stories.length === 0) return null;
  return (
    <section className="ruled">
      <h2>How your games went</h2>
      <ul className="stories">
        {report.stories.map((one) => (
          <li key={one.story} className="between">
            <span>{one.title}</span>
            <b>{one.games}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}
