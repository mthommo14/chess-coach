// Two sides at one board while they play: who is to move and for how long, what each played last and why, and between them
// how they stand. Black is at the top, as on the board beside it. A press goes to the board.
import { useEffect, useState } from 'react';

import type { AiGame } from '@/api/types';

import { Shares } from '../../board/Chances';
import { San } from '../../San';
import { Dots, SideSquare } from '../../ui';
import { sidesNow, sinceText, tookText } from './words';

/** What Stockfish in this browser thinks of the newest move of a game. `cp` is null while it is looking. */
export interface Judged {
  readonly cp: number | null;
}

/** `judged` is null while the engine is off, and `current` says whether it is the game on the board of the page. */
export function Live({ game, judged, current, onOpen, onPoint }: { readonly game: AiGame; readonly judged: Judged | null; readonly current: boolean; readonly onOpen: () => void; readonly onPoint: () => void }) {
  const [black, white] = sidesNow(game);
  return (
    <button type="button" className="live" data-stop={0} aria-current={current || undefined} onClick={onOpen} onFocus={onPoint} onPointerMove={(event) => event.pointerType !== 'touch' && onPoint()}>
      <Side {...black} />
      {judged ? <Between {...judged} /> : null}
      <Side {...white} />
    </button>
  );
}

/** Says nothing to a screen reader: the first sentence of the page has it in words. */
const Between = ({ cp }: Judged) => (
  <span className="stands">
    <Shares cp={cp} looking near="white" across />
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
