// Making a set: where the puzzles come from, what they are about, how hard they are and how many.
import { useState } from 'react';

import type { TrainingSource } from '@/api/types';

import { useBrilliant, useProgress, useStarts, useTraining } from '../../drive/data';
import { colorName, START_FEN } from '../../store/model';
import { positionBoard } from '../../store/play';
import { waitingBoard } from '../../store/waiting';
import { newId } from '../../store/workspace';
import { MATES, MOTIFS } from '../../themes';
import { Btn, Notice, Segment, Select } from '../../ui';
import { Back } from '../Back';
import { Page, Setting, UnderBoard } from '../Page';
import { useSetMaker } from '../practise';
import { newestSight } from '../progress/sights';
import { useSight, type Sight } from '../sight';
import { firstOf, NO_END, requestOf, type Wish } from './wish';
import { howOften, LEVELS } from './words';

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

/**
 * What lies on the board beside it: the puzzle the set begins with, where a kind of mistake last happened, or the pieces at
 * rest where only the server knows what comes.
 */
function useFirst(wish: Wish) {
  const starts = useStarts(wish.level === '' ? null : wish.level);
  const report = useProgress().data;
  const puzzle = starts.data && firstOf(wish, starts.data);
  const mistake = report?.mistakes.find(({ pattern }) => wish.about === `pattern:${pattern}`);
  const request = requestOf(wish, puzzle);
  const known = starts.data || starts.error;
  const sight: Sight | undefined = puzzle
    ? { id: JSON.stringify(request), boards: () => [waitingBoard(newId(), 'New puzzles', puzzle, request)] }
    : (mistake && newestSight(mistake)) || (known ? { id: 'none', boards: () => [positionBoard(newId(), START_FEN)] } : undefined);
  const { shown } = useSight('puzzles', sight);
  const [title, about] = puzzle
    ? [`${colorName(puzzle.orientation)} to move`, 'The set begins with this one.']
    : mistake?.newest
      ? [mistake.title, `${mistake.meaning} ${howOften(mistake)}.`]
      : ['The puzzles come here', wish.count === NO_END ? 'One after another, for as long as you like.' : 'The first one, as soon as the set is made.'];
  return { puzzle: puzzle ?? null, under: sight && shown === sight.id ? <UnderBoard title={title}>{about}</UnderBoard> : null };
}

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
  const first = useFirst({ ...wish, count });
  const create = (asked: Wish) => void make('new', requestOf(asked, asked.about === wish.about && asked.level === wish.level ? first.puzzle : null));
  return (
    <>
      {first.under}
      <Back view="puzzles">Puzzles</Back>
      <Page lead="Make a set">
        <div className="wish">
          <Setting title="About">
            <Select label="About" value={wish.about} onChange={(about) => change({ about })}>
              <option value="">Anything</option>
              {[['Motifs', MOTIFS] as const, ['Checkmates', MATES] as const].map(([name, themes]) => (
                <optgroup key={name} label={name}>
                  {themes.map((one) => (
                    <option key={one.theme} value={`theme:${one.theme}`}>
                      {one.title}
                    </option>
                  ))}
                </optgroup>
              ))}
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
