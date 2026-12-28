// From which day somebody's games are brought in: one of a few, or one of their own.
import { useState } from 'react';

import { Icon } from '../../Icon';
import { pickByKey } from '../../ui';
import { dateOf, dayAt, dayOfReach, EARLIEST, reachesFor, type Reach } from './from';

export interface DayChoice {
  readonly reach: Reach;
  /** The day of their own, as typed. */
  readonly own: string;
}

/** What is chosen, and the day it stands for. With `before` only days that bring in more than there is already. */
export function useDays(zone?: string, before: string | null = null) {
  // The page can stay open over midnight, and what was offered stays what it was.
  const [today] = useState(() => dayAt(Date.now(), zone));
  const reaches = reachesFor(today, before);
  const [choice, choose] = useState<DayChoice>(() => {
    const first = reaches.find(({ reach }) => reach === (before === null ? '3m' : '12m')) ?? reaches[0];
    if (first) return { reach: first.reach, own: '' };
    const yearBefore = dayOfReach('12m', before ?? today, '')!;
    return { reach: 'day', own: yearBefore < EARLIEST ? EARLIEST : yearBefore };
  });
  const day = dayOfReach(choice.reach, today, choice.own);
  return { today, reaches, choice, choose, day: day !== null && (before === null || day < before) ? day : null, before };
}

/** `missing` is whether they went on without a good day, which is said under it. */
export function Days({ days: { today, reaches, choice, choose, before }, missing }: { readonly days: ReturnType<typeof useDays>; readonly missing: boolean }) {
  const all: readonly Reach[] = [...reaches.map(({ reach }) => reach), 'day'];
  // A day of their own begins with the one that was chosen until then: an iPhone shows an empty date as an empty box.
  const pick = (reach: Reach) => choose({ reach, own: choice.own || (reach === 'day' && dayOfReach(choice.reach, today, '')) || '' });
  const own = choice.reach === 'day';
  return (
    <div className="picks" role="radiogroup" aria-label="From which day" onKeyDown={(event) => pickByKey(event, all.indexOf(choice.reach), all.length, (index) => pick(all[index]!))}>
      {reaches.map(({ reach, label, day }) => (
        <button key={reach} type="button" className="row" role="radio" aria-checked={reach === choice.reach} tabIndex={reach === choice.reach ? 0 : -1} onClick={() => pick(reach)}>
          <span className="grow">
            <b>{label}</b>
            <small>From {dateOf(day)}</small>
          </span>
          {reach === choice.reach ? <Icon name="check" /> : null}
        </button>
      ))}
      <div className="row own" role="none">
        <button type="button" className="grow" role="radio" aria-checked={own} tabIndex={own ? 0 : -1} onClick={() => pick('day')}><b>From a day I choose</b></button>
        {own ? (
          <input
            className="day"
            type="date"
            aria-label="The first day"
            aria-invalid={missing || undefined}
            value={choice.own}
            min={EARLIEST}
            max={before ?? today}
            onChange={({ target }) => choose({ reach: 'day', own: target.value })}
            // The arrow keys move through the date and not to another choice.
            onKeyDown={(event) => event.stopPropagation()}
          />
        ) : null}
        {own ? <Icon name="check" /> : null}
      </div>
    </div>
  );
}
