import { PieceImage } from './DeskBoard';
import { clockText } from './format';
import type { Material } from './material';

/** One side beside the board: name, rating, what it has taken and its clock. */
export function Player(props: {
  readonly name: string;
  /** A rating, or how strong Stockfish is playing. */
  readonly rating?: number | string | null;
  readonly color: 'white' | 'black';
  /** Null when the clock is not known; left out when the game has none. */
  readonly clock?: number | null;
  readonly taken?: Material;
}) {
  const { taken } = props;
  return (
    <div className="player">
      <i className={`stone stone-${props.color}`} />
      <b className="clip" title={props.name}>
        {props.name}
      </b>
      {props.rating ? <small>{props.rating}</small> : null}
      {taken ? (
        <span className="taken" role={taken.lead > 0 ? 'img' : undefined} aria-label={taken.lead > 0 ? `${taken.lead} points ahead` : undefined}>
          {taken.taken.map((code, index) => (
            <PieceImage key={index} code={code} />
          ))}
          {taken.lead > 0 ? <small>+{taken.lead}</small> : null}
        </span>
      ) : null}
      {props.clock === undefined ? null : (
        <span className={`clock clock-${props.color}`} role="img" aria-label={props.clock === null ? 'Clock unavailable' : `Clock ${clockText(props.clock)}`}>
          {clockText(props.clock)}
        </span>
      )}
    </div>
  );
}
