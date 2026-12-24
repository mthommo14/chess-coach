// What looks out from under the edge of the window where a sheet was put away, in its colour. A press brings the sheet back.
import type { SideOf, Thing } from '../../geometry';
import { bringBack, SHEET_KEY } from './sheets';
import { thing } from './things';

const OF = {
  talk: { thing: 'tongueTalk', label: 'Bring the coach back', ground: 'paper' },
  score: { thing: 'tongueScore', label: 'Bring the scoresheet back', ground: 'copy' },
} as const satisfies Record<string, { readonly thing: Thing; readonly label: string; readonly ground: string }>;

export function Tongue({ of: name, side }: { readonly of: 'talk' | 'score'; readonly side: SideOf }) {
  const { thing: which, label, ground } = OF[name];
  return (
    <button
      ref={thing(which)}
      type="button"
      className={`tongue ${side}`}
      data-tongue={name}
      data-ground={ground}
      aria-label={label}
      data-tip={label}
      data-key={SHEET_KEY[name]}
      data-tip-side={side === 'l' ? 'right' : undefined}
      onClick={() => bringBack(name)}
    />
  );
}
