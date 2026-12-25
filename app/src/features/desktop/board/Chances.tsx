// How the two sides stand, always beside the board: as much of the bar is White's as White has a chance to win, and each side
// has its number at its own end. The switch that turns the engine off and on stands with it, and stays when the bar is gone.
import { useState, type CSSProperties } from 'react';

import type { Color } from '@/api/types';

import { turnEngine, useAppearance } from '../appearance';
import { useEvaluation } from '../drive/useEvaluation';
import { barPercent, chanceOf, chanceText, evaluationWords, mateIn } from '../format';
import { NO_STOCKFISH } from '../store/status';
import { other } from '../store/model';
import { Dots } from '../ui';

const MEANS = 'That is how often each side wins from positions like this in games of strong players on Lichess, with half of the draws counted for each.';

/** "White 62%, Black 38%. White is a little better." */
export function chancesInWords(cp: number): string {
  const { white, black } = chanceOf(cp);
  return `White ${chanceText(white)}, Black ${chanceText(black)}. ${evaluationWords(cp)}.`;
}

/** The bar by itself. `near` is the side at its foot, or at its left where it lies `across`. */
export function Shares({ cp, looking, near, across = false }: {
  /** White's evaluation; null until there is one. */
  readonly cp: number | null;
  readonly looking: boolean;
  readonly near: Color;
  readonly across?: boolean;
}) {
  // Until the next number is there it stays where it was, and tells nobody anything.
  const [last, setLast] = useState(cp);
  if (cp !== null && cp !== last) setLast(cp);
  const known = cp ?? last ?? 0;
  const share = near === 'white' ? barPercent(known) : 100 - barPercent(known);
  const chance = cp === null ? null : chanceOf(cp);
  const far = other(near);
  // Where one side has it all, the number of the other stands on that side's colour.
  const all = cp !== null && mateIn(cp) !== null ? (cp > 0 ? 'white' : 'black') : null;
  const number = (side: Color) => (chance === null ? null : <>{chance[side]}{all ? null : <small>%</small>}</>);
  return (
    <span className={`shares${across ? ' across' : ''}${cp === null ? ' unknown' : ''}`} data-near={near} data-all={all ?? undefined} aria-hidden>
      <i style={{ '--share': `${share}%` } as CSSProperties} />
      <b data-side={far}>{number(far)}</b>
      <b data-side={near}>{number(near) ?? (looking ? <Dots /> : null)}</b>
    </span>
  );
}

/** `across` lies in the front edge of the board, where nothing has room at its left. The smallest boards are only looked at. */
export function Chances({ near, across, small }: { readonly near: Color; readonly across: boolean; readonly small: boolean }) {
  const { engine } = useAppearance();
  return (
    // A press with the mouse leaves the keyboard where it was: the next Enter goes on with the puzzle, and a letter is the next move.
    <div className={`chances${across ? ' across' : ''}`} onMouseDown={(event) => event.preventDefault()}>
      {engine ? <Bar near={near} across={across} /> : null}
      {small ? null : (
        <button type="button" role="switch" aria-checked={engine} aria-label="Engine" className="engine" data-tip={`Turn the engine ${engine ? 'off' : 'on'}`} data-key="V" onClick={turnEngine}>
          <i />
          <span>Engine</span>
        </button>
      )}
    </div>
  );
}

/** Stockfish says something new many times a second, and only this is drawn again with it. */
function Bar({ near, across }: { readonly near: Color; readonly across: boolean }) {
  const cp = useEvaluation((evaluation) => evaluation.cp);
  const status = useEvaluation((evaluation) => evaluation.status);
  const says = cp !== null ? `${chancesInWords(cp)}\n${MEANS}` : status === 'failed' ? `${NO_STOCKFISH.says}.` : status === 'thinking' ? 'Stockfish is looking.' : undefined;
  return (
    <div className="chance" role="img" tabIndex={0} aria-label={says ?? 'Each side’s chance to win'} data-tip={says} data-explains="" data-tip-side={across ? undefined : 'right'}>
      <Shares cp={cp} looking={status === 'thinking'} near={near} across={across} />
    </div>
  );
}
