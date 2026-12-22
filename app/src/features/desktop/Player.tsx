import type { Color } from '@/api/types';

import { PieceImage } from './DeskBoard';
import { clockText } from './format';
import type { Material } from './material';
import { Stone } from './ui';

/** One side beside the board: name, rating and what it has taken. */
export function Player(props: {
  readonly name: string;
  /** A rating, or how strong Stockfish is playing. */
  readonly rating?: number | string | null;
  readonly color: Color;
  readonly taken?: Material;
}) {
  const { taken } = props;
  return (
    <div className="player">
      <Stone color={props.color} />
      <b className="clip" title={props.name}>
        {props.name}
      </b>
      {props.rating ? <small>{props.rating}</small> : null}
      {taken ? (
        <span className={`taken ${props.color === 'white' ? 'dark' : 'light'}`} role={taken.lead > 0 ? 'img' : undefined} aria-label={taken.lead > 0 ? `${taken.lead} points ahead` : undefined}>
          {taken.taken.map((code, index) => (
            <span key={index} className={code === taken.taken[index - 1] ? 'same' : undefined}>
              <PieceImage code={code} />
            </span>
          ))}
          {taken.lead > 0 ? <small>+{taken.lead}</small> : null}
        </span>
      ) : null}
    </div>
  );
}

/** Null when what the clock showed is not known. */
export function Clock({ color, seconds }: { readonly color: Color; readonly seconds: number | null }) {
  const text = clockText(seconds);
  return (
    <span className={`clock push ${color}${text.length > 5 ? ' long' : ''}`} role="img" aria-label={seconds === null ? 'Clock unavailable' : `Clock ${text}`}>
      {text}
    </span>
  );
}
