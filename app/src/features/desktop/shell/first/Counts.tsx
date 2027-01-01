// How many games are looked at, each number with how long that takes.
import { upperFirst } from '../../format';
import { Icon } from '../../Icon';
import { pickByKey } from '../../ui';
import { waitWords, type Offer } from './count';

export function Counts({ offers, chosen, onChoose }: { readonly offers: readonly Offer[]; readonly chosen: number; readonly onChoose: (count: number) => void }) {
  const at = offers.findIndex(({ count }) => count === chosen);
  return (
    <div className="picks" role="radiogroup" aria-label="How many games" onKeyDown={(event) => pickByKey(event, at, offers.length, (index) => onChoose(offers[index]!.count))}>
      {offers.map(({ count, looks, all }) => (
        <button key={count} type="button" className="row" role="radio" aria-checked={count === chosen} tabIndex={count === chosen ? 0 : -1} onClick={() => onChoose(count)}>
          <span className="grow">
            <b>{count} games</b>
            <small>{all ? `All there are, ${waitWords(looks)}` : upperFirst(waitWords(looks))}</small>
          </span>
          {count === chosen ? <Icon name="check" /> : null}
        </button>
      ))}
    </div>
  );
}
