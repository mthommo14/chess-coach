// Making a set: where the puzzles come from, what they are about, how hard they are and how many.
import { useState } from 'react';

import type { TrainingSource } from '@/api/types';

import { useBrilliant, useTraining } from '../../drive/data';
import { THEMES } from '../../themes';
import { Btn, Notice, Segment, Select } from '../../ui';
import { Back } from '../Back';
import { Page, Setting } from '../Page';
import { useSetMaker } from '../practise';
import { NO_END, requestOf, type Wish } from './wish';
import { LEVELS } from './words';

const SOURCES: readonly { readonly value: TrainingSource; readonly label: string }[] = [
  { value: 'mix', label: 'Both' },
  { value: 'mine', label: 'My games' },
  { value: 'library', label: 'Library' },
];
const COUNTS = [5, 10, 20].map((value) => ({ value, label: String(value) }));

/** What was picked last is still picked when another set is made. */
let last: Wish = { source: 'mix', about: '', level: '', count: 10 };
const keep = (wish: Wish) => {
  last = wish;
};

export function NewSet() {
  const [wish, setWish] = useState(last);
  const patterns = useTraining().data?.patterns ?? [];
  const kinds = useBrilliant().data?.kinds.filter(({ count }) => count > 0) ?? [];
  const { making, error, make } = useSetMaker();
  const change = (next: Partial<Wish>) => {
    const now = { ...wish, ...next };
    keep(now);
    setWish(now);
  };
  // A kind of mistake has only so many puzzles, so a practice without an end is not about one.
  const ends = wish.about.startsWith('pattern:');
  const count = ends && wish.count === NO_END ? 10 : wish.count;
  const create = (asked: Wish) => void make('new', requestOf(asked));
  return (
    <>
      <Back view="puzzles">Puzzles</Back>
      <Page lead="Make a set">
        <div className="wish">
          <Setting title="About">
            <Select label="About" value={wish.about} onChange={(about) => change({ about })}>
              <option value="">Anything</option>
              <optgroup label="Ideas">
                {THEMES.map((one) => (
                  <option key={one.theme} value={`theme:${one.theme}`}>
                    {one.title}
                  </option>
                ))}
              </optgroup>
              {kinds.length > 0 ? (
                <optgroup label="Brilliant moves">
                  <option value="brilliant:any">Any brilliant move</option>
                  {kinds.map((one) => (
                    <option key={one.kind} value={`brilliant:${one.kind}`}>
                      {one.title}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {patterns.length > 0 ? (
                <optgroup label="My mistakes">
                  {patterns.map((one) => (
                    <option key={one.pattern} value={`pattern:${one.pattern}`}>
                      {one.title}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </Select>
          </Setting>
          <Setting title="From">
            <Segment label="From" value={wish.source} options={SOURCES} onChange={(source) => change({ source })} />
          </Setting>
          {/* A puzzle from a game of the player's own has no rating. */}
          {wish.source === 'mine' ? null : (
            <Setting title="Level">
              <Select label="Level" value={wish.level} onChange={(level) => change({ level: level as Wish['level'] })}>
                <option value="">My own</option>
                {LEVELS.map((one) => (
                  <option key={one.level} value={one.level}>
                    {one.title}
                  </option>
                ))}
              </Select>
            </Setting>
          )}
          <Setting title="How many">
            <Segment label="How many" value={count} options={ends ? COUNTS : [...COUNTS, { value: NO_END, label: 'No end' }]} onChange={(next) => change({ count: next })} />
          </Setting>
        </div>
        {error ? (
          <Notice
            tone="error"
            action={
              wish.level !== '' && wish.source !== 'mine' ? (
                <Btn look="quiet" onClick={() => { change({ level: '' }); create({ ...wish, level: '', count }); }}>My own level</Btn>
              ) : wish.about !== '' ? (
                <Btn look="quiet" onClick={() => { change({ about: '' }); create({ ...wish, about: '', count }); }}>Any idea</Btn>
              ) : undefined
            }
          >
            {error}
          </Notice>
        ) : null}
        <div className="acts">
          <Btn look="ink" busy={making !== null} onClick={() => create({ ...wish, count })}>
            {count === NO_END ? 'Begin' : 'Make it'}
          </Btn>
        </div>
      </Page>
    </>
  );
}
