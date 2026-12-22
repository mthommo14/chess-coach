import { useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { PuzzleSetSummary, TrainingSource } from '@/api/types';
import { usePractice } from '@/features/practice/PracticeProvider';
import { setProgressText, setStatus, useSetProgress } from '@/features/puzzle/setProgress';
import { rememberSetSummaries } from '@/features/puzzle/setSummaries';

import { useAsk } from './ask';
import { Catalog, Diagram } from './Catalog';
import { plural, whenText } from './format';
import { Icon } from './Icon';
import { reload, useResource } from './resource';
import { navigate } from './route';
import { THEMES } from './themes';
import { showToast } from './toast';
import { trainOn } from './training';
import { Bits, Blank, Btn, Choice, Notice, Skeleton } from './ui';

const SETS_SHOWN = 8;

export function PuzzlesScreen() {
  const sets = useResource('sets', () =>
    api.puzzleSets().then((found) => {
      rememberSetSummaries(found);
      return found;
    }),
  );
  const [all, setAll] = useState(false);
  const list = sets.data;
  const [latest, ...older] = list ?? [];
  return (
    <Catalog title="Puzzle sets" detail={list && list.length > 0 ? plural(list.length, 'set') : null} dockTitle="Make a set" dock={<MakeSet />}>
      {sets.error && !list ? (
        <Blank alert title="Couldn’t load your sets" detail={sets.error} action={<Btn look="outline" icon="rotate-ccw" onClick={() => reload('sets')}>Try again</Btn>} />
      ) : !list ? (
        <LoadingSets />
      ) : latest ? (
        <>
          <LatestSet set={latest} />
          {older.slice(0, all ? undefined : SETS_SHOWN).map((set) => (
            <SetRow key={set.id} set={set} />
          ))}
          {!all && older.length > SETS_SHOWN ? (
            <Btn icon="chevron-down" onClick={() => setAll(true)}>
              Show all {list.length}
            </Btn>
          ) : null}
        </>
      ) : (
        <Blank title="No puzzle sets yet" detail="Choose what to work on and make the first one." />
      )}
    </Catalog>
  );
}

/** How far the set has got, what its button does and where it goes. */
function useSet(set: PuzzleSetSummary) {
  const practice = usePractice();
  const status = setStatus(set, useSetProgress(set.id));
  return {
    action: { new: 'Start', in_progress: 'Resume', done: 'Play again' }[status.kind],
    progress: status.kind === 'new' ? 'Not started' : setProgressText(status),
    open: () => {
      practice.openSet(set.id, { restart: status.kind === 'done' });
      navigate({ view: 'solve', set: set.id });
    },
  };
}

function LatestSet({ set }: { readonly set: PuzzleSetSummary }) {
  const { action, progress, open } = useSet(set);
  return (
    <div className="feature">
      <Diagram fen={set.first_fen} orientation={set.orientation} />
      <div>
        <Bits>
          <span>Latest set</span>
          <span>{whenText(set.created_at)}</span>
        </Bits>
        <h2>{set.title}</h2>
        <p>{contents(set)}</p>
        <small>{progress}</small>
        <Btn look="primary" icon={action === 'Play again' ? 'rotate-ccw' : 'play'} onClick={open}>
          {action}
        </Btn>
      </div>
    </div>
  );
}

/** Two sets on one subject are told apart by when they were made and what is in them. */
function SetRow({ set }: { readonly set: PuzzleSetSummary }) {
  const { action, progress, open } = useSet(set);
  return (
    <button type="button" className="set-row" onClick={open}>
      <Diagram fen={set.first_fen} orientation={set.orientation} />
      <span className="grow">
        <small>{whenText(set.created_at)}</small>
        <b>{set.title}</b>
        <span className="about-set clamp-2">{contents(set)}</span>
        <small>{progress}</small>
      </span>
      <span className="set-action">{action}</span>
    </button>
  );
}

/** "10 puzzles. From your last games, the most costly first." */
const contents = (set: PuzzleSetSummary) => `${plural(set.count, 'puzzle')}. ${set.rationale}`;

function LoadingSets() {
  return (
    <div role="status" aria-label="Loading your sets">
      <div className="feature">
        <Diagram />
        <Skeleton lines={4} width="70%" />
      </div>
      {[0, 1, 2].map((row) => (
        <div key={row} className="set-row">
          <Diagram />
          <Skeleton lines={3} width="60%" />
        </div>
      ))}
    </div>
  );
}

const SOURCES = [
  { value: 'mix', label: 'Both' },
  { value: 'mine', label: 'My games' },
  { value: 'library', label: 'Library' },
] as const satisfies readonly { value: TrainingSource; label: string }[];
const COUNTS = [5, 10, 15].map((value) => ({ value, label: String(value) }));
const HARDER = [
  { value: -1, label: 'Easier' },
  { value: 0, label: 'My level' },
  { value: 1, label: 'Harder' },
] as const;

function MakeSet() {
  const practice = usePractice();
  const { ask: askCoach } = useAsk();
  const progress = useResource('progress', () => api.progress());
  const patterns = useResource('patterns', () => api.trainingPatterns());
  const mine = progress.data?.mistakes ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const [source, setSource] = useState<TrainingSource>('mix');
  const [count, setCount] = useState(10);
  const [harder, setHarder] = useState<number>(0);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Until he chooses, the focus is what costs him most.
  const focus = picked ?? (mine[0] ? `p:${mine[0].pattern}` : 'any');
  const others = (patterns.data ?? []).filter((one) => !mine.some((his) => his.pattern === one.pattern));
  const meaning = (patterns.data ?? []).find((one) => `p:${one.pattern}` === focus)?.meaning;

  const make = () => {
    setMaking(true);
    setError(null);
    const [kind, name] = [focus.slice(0, 1), focus.slice(2)];
    trainOn({ count, source, harder, ...(kind === 'p' ? { pattern: name } : kind === 't' ? { theme: name } : {}) }, practice.openSet).then(
      ({ set, opened }) => {
        setMaking(false);
        if (opened && set.count < count) showToast(`Only ${plural(set.count, 'puzzle')} fitted.`);
      },
      (caught: unknown) => {
        setMaking(false);
        setError(caught instanceof ApiError ? caught.message : 'The set could not be made.');
      },
    );
  };
  const ask = () => {
    const title =
      [...mine, ...(patterns.data ?? [])].find((one) => `p:${one.pattern}` === focus)?.title ??
      THEMES.find((one) => `t:${one.theme}` === focus)?.title;
    const from = source === 'mine' ? 'my games' : source === 'library' ? 'the library' : 'my games and the library';
    askCoach(`Make me ${count} puzzles${title ? ` on "${title.toLowerCase()}"` : ''} from ${from}.`);
  };

  return (
    <form
      className="panel"
      onSubmit={(event) => {
        event.preventDefault();
        make();
      }}
    >
      <div className="field">
        <label className="field-label" htmlFor="focus">
          Work on
        </label>
        <div className="select">
          <select id="focus" value={focus} onChange={(event) => setPicked(event.target.value)}>
            {mine.length > 0 ? (
              <optgroup label="From your games">
                {mine.map((one) => (
                  <option key={one.pattern} value={`p:${one.pattern}`}>
                    {one.title} ({one.count})
                  </option>
                ))}
              </optgroup>
            ) : null}
            <optgroup label="Tactics and endings">
              {THEMES.map((one) => (
                <option key={one.theme} value={`t:${one.theme}`}>
                  {one.title}
                </option>
              ))}
            </optgroup>
            {others.length > 0 ? (
              <optgroup label="Other mistakes">
                {others.map((one) => (
                  <option key={one.pattern} value={`p:${one.pattern}`}>
                    {one.title}
                  </option>
                ))}
              </optgroup>
            ) : null}
            <option value="any">Anything</option>
          </select>
          <Icon name="chevron-down" />
        </div>
        {meaning ? <small>{meaning}</small> : null}
      </div>
      <div className="field">
        <span className="field-label">From</span>
        <Choice label="From" value={source} options={SOURCES} onChange={setSource} />
      </div>
      <div className="field">
        <span className="field-label">Puzzles</span>
        <Choice label="Puzzles" value={count} options={COUNTS} onChange={setCount} />
      </div>
      <div className="field">
        <span className="field-label">Difficulty</span>
        <Choice label="Difficulty" value={harder} options={HARDER} onChange={setHarder} disabled={source === 'mine'} />
      </div>
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : null}
      <div className="row acts">
        <Btn look="outline" icon="plus" type="submit" busy={making}>
          Make the set
        </Btn>
        <Btn icon="message-circle" onClick={ask}>
          Ask the coach to choose
        </Btn>
      </div>
    </form>
  );
}
