// The window that asks for somebody's account on Chess.com or Lichess, in two steps: its name, then whether that is them
// and from which day their games are brought in. Closing it is an answer too, and nothing is lost by it.
import { useEffect, useRef, useState } from 'react';

import type { Account } from '@/api/types';

import { useOver } from '../../over';
import { showToast } from '../../toast';
import { Btn } from '../../ui';
import { closeOver, Over } from '../Over';
import { Days, useDays } from './Days';
import { hasKeys } from './focusBack';
import { dateOf, EARLIEST } from './from';
import { hasPlayed, SITE_NAME, type Link } from './link';
import { FoundCard, NameForm, Ways } from './NameForm';
import type { Sought } from './told';
import { useCount } from './useCount';
import { useLink, type Linking } from './useLink';

interface LinkUpProps {
  /** An account that was found on the page, which is then the only question. */
  readonly start?: Link;
  /** The time zone of who is here already. Without one it is that of the browser. */
  readonly zone?: string;
  /** Links it. The window stays until this has ended, and says what stood in the way. */
  readonly onTake: (account: Account, since: string | null) => Promise<void>;
  /** On without an account that cannot be linked now. */
  readonly onWithout?: (sought: Sought) => void;
  /** It was closed. `taking` is whether an account is being linked all the same. */
  readonly onClose: (taking: boolean) => void;
}

/** Mounted while it is open. */
export function LinkUp({ start, zone, onTake, onWithout, onClose }: LinkUpProps) {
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
          zone={zone}
          linking={linking}
          onWithout={without}
          onYes={(since) => take(() => onTake(account, since))}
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

function Confirm({ account, zone, linking, onYes, onNo, onWithout }: {
  readonly account: Account;
  readonly zone?: string;
  readonly linking: Linking;
  readonly onYes: (since: string | null) => void;
  /** Null closes the window. */
  readonly onNo: (() => void) | null;
  readonly onWithout?: () => void;
}) {
  const days = useDays(zone);
  const [asked, setAsked] = useState(false);
  const played = hasPlayed(account);
  const counted = useCount(account, played ? days.day : null, days.today, zone);
  const { link: { trouble }, busy } = linking;
  const site = SITE_NAME[account.site];
  const yes = () => {
    if (!played) return onYes(null);
    if (days.day !== null) return onYes(days.day);
    setAsked(true);
  };
  const missing = asked && days.day === null;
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
          <h3>From which day shall I bring in your games?</h3>
          <Days days={days} missing={missing} />
          {missing ? <p className="how-many problem" role="alert">Which day? Choose one from {dateOf(EARLIEST)} to today.</p> : (
            <p className="how-many" aria-live="polite">{counted} {account.site === 'chess.com' ? 'Chess.com does not share which puzzles you solved there.' : null}</p>
          )}
        </>
      ) : (
        <p>There are no games there yet, so let us play the first one. When you play on {site}, press &quot;Look for new games&quot; and I bring them in.</p>
      )}
      {trouble ? <p className="problem" role="alert">{trouble.says}</p> : null}
      {trouble?.remedies.length ? <div className="acts"><Ways linking={linking} onWithout={onWithout} /></div> : null}
      <div ref={ways} className="acts">
        <Btn look="ink" busy={busy === 'take'} onClick={yes}>{played ? 'Yes, bring in my games' : 'Yes, that is me'}</Btn>
        <Btn disabled={busy !== null} onClick={onNo ?? closeOver}>That is not me</Btn>
      </div>
    </>
  );
}

/** After it was closed without an answer. */
export const sayLater = () => showToast('You can link it any time, on the page about you.');
