import { useState } from 'react';

import { api } from '@/api/client';
import type { PuzzleSetSummary, TrainingSource } from '@/api/types';
import { setStatus, useSetProgress } from '@/features/puzzle/setProgress';

import { openSet } from '../drive/actions';
import { useSets } from '../drive/data';
import { Icon } from '../Icon';
import { reload, useResource } from '../resource';
import { THEMES } from '../themes';
import { Btn, Failed, Row, Seg, Select, Skeleton } from '../ui';
import { useSetMaker } from './practise';

const SHOWN = 12;

export function SetsLibrary() {
  const [making, setMaking] = useState(false);
  const [all, setAll] = useState(false);
  const { data, error } = useSets();
  if (making) return <NewSet onBack={() => setMaking(false)} />;
  return (
    <>
      <h1>Puzzle sets</h1>
      {data ? (
        data.length > 0 ? (
          <>
            {data.slice(0, all ? undefined : SHOWN).map((set) => <SetRow key={set.id} set={set} />)}
          </>
        ) : (
          <p>No sets yet.</p>
        )
      ) : error ? (
        <Failed onRetry={() => reload('sets')}>{error}</Failed>
      ) : (
        <Skeleton label="Loading your puzzle sets" lines={4} />
      )}
      <div className="actions">
        <Btn look="outline" icon="plus" onClick={() => setMaking(true)}>
          Make a set
        </Btn>
        {data && data.length > SHOWN && !all ? <Btn onClick={() => setAll(true)}>Show all</Btn> : null}
      </div>
    </>
  );
}

function SetRow({ set }: { readonly set: PuzzleSetSummary }) {
  const status = setStatus(set, useSetProgress(set.id));
  const done = status.kind === 'new' ? 0 : status.done;
  return (
    <Row
      icon={status.kind === 'done' ? 'circle-check' : 'puzzle'}
      tone={status.kind === 'done' ? 'good' : undefined}
      title={set.title}
      label={`${set.title}, ${done} of ${status.total} done`}
      extra={`${done} / ${status.total}`}
      onClick={() => openSet(set)}
    />
  );
}

const SOURCES: readonly { readonly value: TrainingSource; readonly label: string }[] = [
  { value: 'mix', label: 'Both' },
  { value: 'mine', label: 'My games' },
  { value: 'library', label: 'Library' },
];
const COUNTS = [5, 10, 20].map((value) => ({ value, label: String(value) }));
const HARDER = [
  { value: -1, label: 'Easier' },
  { value: 0, label: 'Usual' },
  { value: 1, label: 'Harder' },
];

function NewSet({ onBack }: { readonly onBack: () => void }) {
  const [source, setSource] = useState<TrainingSource>('mix');
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState(10);
  const [harder, setHarder] = useState(0);
  const patterns = useResource('patterns', () => api.trainingPatterns()).data ?? [];
  const { making, error, make } = useSetMaker();
  const [kind, name] = topic.split(':');
  const create = () => void make('new', { count, source, harder, ...(kind === 'pattern' ? { pattern: name } : kind === 'theme' ? { theme: name } : {}) });
  return (
    <>
      <button type="button" className="return" onClick={onBack}>
        <Icon name="arrow-left" />
        Puzzle sets
      </button>
      <h1>Make a set</h1>
      <div className="field">
        <span>From</span>
        <Seg label="From" value={source} options={SOURCES} onChange={setSource} />
      </div>
      <label className="field">
        <span>Topic</span>
        <Select value={topic} onChange={setTopic}>
          <option value="">Anything</option>
          {patterns.length > 0 ? (
            <optgroup label="My mistakes">
              {patterns.map((one) => (
                <option key={one.pattern} value={`pattern:${one.pattern}`}>
                  {one.title}
                </option>
              ))}
            </optgroup>
          ) : null}
          <optgroup label="Tactics">
            {THEMES.map((one) => (
              <option key={one.theme} value={`theme:${one.theme}`}>
                {one.title}
              </option>
            ))}
          </optgroup>
        </Select>
      </label>
      <div className="field">
        <span>Puzzles</span>
        <Seg label="Puzzles" value={count} options={COUNTS} onChange={setCount} />
      </div>
      {source === 'mine' ? null : (
        <div className="field">
          <span>Difficulty</span>
          <Seg label="Difficulty" value={harder} options={HARDER} onChange={setHarder} />
        </div>
      )}
      {error ? <Failed onRetry={create}>{error}</Failed> : null}
      <div className="actions">
        <Btn look="primary" icon="puzzle" busy={making !== null} onClick={create}>
          Make set
        </Btn>
      </div>
    </>
  );
}
