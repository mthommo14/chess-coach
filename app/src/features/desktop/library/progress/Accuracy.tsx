// How accurate the games were, twenty at a time. What is not known is as easy to see as what is.
import type { ProgressReport } from '@/api/types';

import { Section } from '../Page';
import { accuracyWords, marksOf } from './words';

export function Accuracy({ over }: { readonly over: ProgressReport['over_time'] }) {
  const words = accuracyWords(over);
  if (!words) return null;
  const marks = marksOf(over.blocks);
  return (
    <Section title="Accuracy" detail={`${over.games_each} games each`} about={words}>
      {/* One group alone is said in words. */}
      {marks.length < 2 ? null : (
        <ol className="acc" aria-label={`Accuracy, ${over.games_each} games each`}>
          {marks.map(({ id, left, top, middle, height, value, day, says }) => (
            <li key={id} style={{ left: `${left}%` }} data-tip={says}>
              <span className="sr-only">{says}</span>
              <span aria-hidden>
                <i style={{ top: `${top}%`, height: `${height}%` }} />
                <u style={{ top: `${middle}%` }} />
                <b style={{ top: `${top}%` }}>{value}</b>
                <small>{day}</small>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
