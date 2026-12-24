// Two sides at one board while they play: who is to move and for how long, what each played last and why, and between them
// how they stand. Black is at the top, as on the board beside it. A press goes to the board.
import { useEffect, useState } from 'react';

import type { AiGame } from '@/api/types';

import { barPercent, evaluationNumber } from '../../format';
import { San } from '../../San';
import { Dots, SideSquare } from '../../ui';
import { sidesNow, sinceText, tookText } from './words';

/** What Stockfish in this browser thinks of a game. `cp` is null while it has not looked. */
export interface Judged {
  readonly cp: number | null;
  /** Whether the player reads numbers. */
  readonly numbers: boolean;
}

/** `judged` is null when the player is not to know, or does not want to. */
export function Live({ game, judged, onOpen, onPoint }: { readonly game: AiGame; readonly judged: Judged | null; readonly onOpen: () => void; readonly onPoint: () => void }) {
  const [black, white] = sidesNow(game);
  return (
    <button type="button" className="live" onClick={onOpen} onFocus={onPoint} onPointerMove={(event) => event.pointerType !== 'touch' && onPoint()}>
      <Side {...black} />
      {judged ? <Between {...judged} /> : null}
      <Side {...white} />
    </button>
  );
}

/** Says nothing to a screen reader: the first sentence of the page has it in words. */
const Between = ({ cp, numbers }: Judged) => (
  <span className={`stands${cp === null ? ' unknown' : ''}`} aria-hidden>
    <span>
      <i style={{ transform: `scaleX(${cp === null ? 0.5 : barPercent(cp) / 100})` }} />
    </span>
    {numbers ? <small>{cp === null ? null : evaluationNumber(cp)}</small> : null}
  </span>
);

function Side({ color, name, talks, since, last }: ReturnType<typeof sidesNow>[number]) {
  return (
    <span className="side-of">
      <SideSquare color={color} />
      <b className="clip">{name}</b>
      <small>{since ? <Since key={since} since={since} /> : last && tookText(last.seconds)}</small>
      <span className={`last-of${talks ? ' talks' : ''}`}>
        {last ? <San san={last.san} number={last.number} /> : null}
        {last?.said ? <> {last.said}</> : null}
      </span>
    </span>
  );
}

/** How long a side has been thinking, second by second. */
function Since({ since }: { readonly since: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <span className="sr-only">is thinking</span>
      <Dots />
      <span aria-hidden>{sinceText(since, now)}</span>
    </>
  );
}
