import type { Color } from '@/api/types';

import { barPercent, barText, mateIn, scoreText } from '../format';

/** White's share of the position, at the foot unless the board is turned round. */
export function EvalBar(props: { readonly cp: number | null; readonly failed: boolean; readonly orientation: Color; /** A mate is there but not said. */ readonly quiet: boolean }) {
  const { cp } = props;
  const percent = cp === null ? 50 : barPercent(cp);
  const hidden = props.quiet && cp !== null && mateIn(cp) !== null;
  const text = cp === null ? (props.failed ? '' : '…') : hidden ? '' : barText(cp);
  const said = cp === null ? (props.failed ? 'No evaluation' : 'Stockfish is looking') : hidden ? `${cp > 0 ? 'White' : 'Black'} is winning` : `White ${scoreText(cp)}`;
  return (
    <div className={`bar${props.orientation === 'black' ? ' flipped' : ''}${cp === null ? ' waiting' : ''}`} role="img" aria-label={said} data-tip={said}>
      <div style={{ height: `${percent}%` }} />
      <i />
      <b className={(cp ?? 0) >= 0 ? 'white' : 'black'}>{text}</b>
    </div>
  );
}
