// The window that asks for somebody's account on Chess.com or Lichess, in two steps: its name, then whether that is them
// and how many of their games are looked at. Closing it is an answer too, and nothing is lost by it.
import { useEffect, useRef, useState } from 'react';

import type { Account } from '@/api/types';

import { useOver } from '../../over';
import { showToast } from '../../toast';
import { Btn } from '../../ui';
import { closeOver, Over } from '../Over';
import { COUNTS, countedWords, offersFor, UNCOUNTED } from './count';
import { Counts } from './Counts';
import { hasKeys } from './focusBack';
import { hasPlayed, SITE_NAME, type Link } from './link';
import { FoundCard, NameForm, Ways } from './NameForm';
import type { Sought } from './told';
import { useCount } from './useCount';
import { useLink, type Linking } from './useLink';

interface LinkUpProps {
  /** An account that was found on the page, which is then the only question. */
  readonly start?: Link;
  /** Links it. The window stays until this has ended, and says what stood in the way. */
  readonly onTake: (account: Account, count: number | null) => Promise<void>;
  /** On without an account that cannot be linked now. */
  readonly onWithout?: (sought: Sought) => void;
  /** It was closed. `taking` is whether an account is being linked all the same. */
  readonly onClose: (taking: boolean) => void;
}

/** Mounted while it is open. */
export function LinkUp({ start, onTake, onWithout, onClose }: LinkUpProps) {
  const linking = useLink(start, start !== undefined);
  const { link, busy, field, turn, take } = linking;
  const { account } = link;
  const step = account ? 'confirm' : 'name';
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // On a phone the keyboard would come up over the question before it was read.
    (field.current && hasKeys() ? field.current : top.current)?.focus();
    top.current?.closest('dialog')?.scrollTo(0, 0);
  }, [step, field]);
  const back = () => turn({ ...link, account: null, trouble: null });
  useOver(account && !start ? 1 : 0, back);

  const without = onWithout && (() => onWithout({ site: link.site, username: account?.username ?? link.username, why: link.trouble?.away ? 'away' : 'full' }));
  const title = account ? 'Is this you?' : `Would you like to link your ${SITE_NAME[link.site]} account?`;
  return (
    <Over label={title} className="link-up" onClose={() => onClose(busy === 'take')}>
      <h2 ref={top} tabIndex={-1}>{title}</h2>
      {account ? (
        <Confirm
          key={account.username}
          account={account}
          linking={linking}
          onWithout={without}
          onYes={(count) => take(() => onTake(account, count))}
          onNo={start ? null : back}
        />
      ) : (
        <>
          <p>I read your public games, and we go through the moments that decided them. No password needed.</p>
          <NameForm linking={linking} look="ink" onWithout={without} after={<Btn onClick={closeOver}>Not now</Btn>} />
        </>
      )}
    </Over>
  );
}

function Confirm({ account, linking, onYes, onNo, onWithout }: {
  readonly account: Account;
  readonly linking: Linking;
  readonly onYes: (count: number | null) => void;
  /** Null closes the window. */
  readonly onNo: (() => void) | null;
  readonly onWithout?: () => void;
}) {
  const [count, setCount] = useState(COUNTS[0]!);
  const played = hasPlayed(account);
  const counted = useCount(account, played);
  const { link: { trouble }, busy } = linking;
  const site = SITE_NAME[account.site];
  // On a low phone what stands in the way would be below the edge of the window.
  const ways = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (trouble) ways.current?.scrollIntoView({ block: 'nearest' });
  }, [trouble]);
  return (
    <>
      <FoundCard account={account} />
      {played ? (
        <>
          <h3>How many of your games shall I look at?</h3>
          <Counts offers={offersFor(counted && !counted.more ? counted.games : undefined)} chosen={count} onChoose={setCount} />
          <p className="how-many" aria-live="polite">
            {counted === undefined ? 'Counting your games.' : counted ? countedWords(counted, count) : UNCOUNTED}
            {account.site === 'chess.com' ? ' Chess.com does not share which puzzles you solved there.' : null}
          </p>
        </>
      ) : (
        <p>There are no games there yet, so let us play the first one. When you play on {site}, press &quot;Look for new games&quot; and I bring them in.</p>
      )}
      {trouble ? <p className="problem" role="alert">{trouble.says}</p> : null}
      {trouble?.remedies.length ? <div className="acts"><Ways linking={linking} onWithout={onWithout} /></div> : null}
      <div ref={ways} className="acts">
        <Btn look="ink" busy={busy === 'take'} onClick={() => onYes(played ? count : null)}>{played ? 'Yes, look at my games' : 'Yes, that is me'}</Btn>
        <Btn disabled={busy !== null} onClick={onNo ?? closeOver}>That is not me</Btn>
      </div>
    </>
  );
}

/** After it was closed without an answer. */
export const sayLater = () => showToast('You can link it any time, on the page about you.');
