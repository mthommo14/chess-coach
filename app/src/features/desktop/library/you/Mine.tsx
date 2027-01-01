// The account on the hosted copy: who is signed in and where, the account on Chess.com or Lichess that their games come
// from, and the way to take all of it away.
import { useState } from 'react';

import { api } from '@/api/client';
import { canFetch, setPlayer, useSite } from '@/api/site';
import type { MyAccount, PlayerDetails } from '@/api/types';
import { usePlayers } from '@/features/players/usePlayers';
import { dateText } from '@/features/signin/clockWords';
import { deleteAccount, leave } from '@/features/signin/signOut';

import { usePlayer } from '../../drive/data';
import { bringOlder, lookAtMore } from '../../drive/begins';
import { messageOf } from '../../drive/walks';
import { plural } from '../../format';
import { refreshGames } from '../../games';
import { isGoing, useJobs } from '../../jobs';
import { invalidate, provide, reload, useResource } from '../../resource';
import { furtherFor, type Offer } from '../../shell/first/count';
import { Counts } from '../../shell/first/Counts';
import { Days, useDays } from '../../shell/first/Days';
import { dateOf, EARLIEST } from '../../shell/first/from';
import { SITE_NAME } from '../../shell/first/link';
import { keepSought } from '../../shell/first/sought';
import { closeOver, Over } from '../../shell/Over';
import { showToast } from '../../toast';
import { Btn, Failed, Skeleton } from '../../ui';
import { Page, Section, Setting } from '../Page';
import { AskAccount } from './Account';
import { PlayerRows } from './PlayerRows';
import { Question } from './Question';
import { deleting, devicesWords, fetchingAt, linkWhen, seenWords, sinceWords, unlinking } from './words';

/** What is kept, what for and who gets it. */
const PRIVACY = '/privacy.html';

export function YourAccount() {
  const { data: player, error } = usePlayer();
  const { data: account, error: noAccount } = useResource<MyAccount>('account', () => api.account());
  const { players } = usePlayers();
  const [deletes, setDeletes] = useState(false);
  const failed = error ?? noAccount;
  if (!player || !account) {
    return (
      <Page lead="Your account">
        {failed ? <Failed onRetry={() => (error ? reload('player') : reload('account'))}>{failed}</Failed> : <Skeleton label="Loading your account" rows={6} />}
      </Page>
    );
  }
  const zone = player.time_zone;
  return (
    <>
      <Page lead="Your account">
        <div className="account">
          <Section title="Signed in">
            <Setting title={account.email} about={`On this device until ${dateText(Date.parse(account.session_ends), zone)}`}>
              <Btn look="quiet" onClick={() => leave()}>Sign out</Btn>
            </Setting>
            {account.sessions > 1 ? (
              <Setting title="Other devices" about={devicesWords(account.sessions)}>
                <Btn look="quiet" onClick={() => leave(false, true)}>Sign out everywhere</Btn>
              </Setting>
            ) : null}
          </Section>
          <Linked player={player} account={account} />
          {players.length > 1 ? <Section title="Who plays here"><PlayerRows /></Section> : null}
        </div>
        {/* The owner's is not deleted here (docs/api.md). */}
        {account.owner ? null : (
          <div className="apart">
            <Section title="Delete my account">
              <p>This erases your games, your puzzles, our talks and your email address. Nobody can bring them back.</p>
              <Btn look="quiet" onClick={() => setDeletes(true)}>Delete my account</Btn>
            </Section>
          </div>
        )}
        <p className="licences"><a href={PRIVACY} target="_blank" rel="noopener">What I keep about you</a></p>
      </Page>
      {deletes ? (
        <Question
          asks="Delete your account?"
          says={deleting(player)}
          yes="Delete everything"
          no="Keep it"
          onYes={async () => {
            await deleteAccount();
            // The page begins again at the door.
            await new Promise(() => undefined);
          }}
          onClose={() => setDeletes(false)}
        />
      ) : null}
    </>
  );
}

/** Where their games come from, or the way to say so. */
function Linked({ player, account: { link_from: from } }: { readonly player: PlayerDetails; readonly account: MyAccount }) {
  const { hosted } = useSite();
  const [asking, setAsking] = useState<'unlink' | 'older' | 'more' | null>(null);
  const job = useJobs().find(({ kind }) => kind !== 'game') ?? null;
  const going = job !== null && isGoing(job);
  const zone = player.time_zone;
  const again = linkWhen(from, zone);
  const close = () => setAsking(null);
  if (!canFetch(hosted, player)) {
    // Set up by hand, on the computer where their games are fetched.
    return player.site ? <Section title={`Your ${SITE_NAME[player.site]} account`}><Setting title={player.username} about={fetchingAt(null, player.fetched_at, zone)} /></Section> : null;
  }
  if (!player.site) {
    if (!again) return <AskAccount />;
    return <Section title="Your games"><p>You have linked two accounts in the last 30 days. You can link another one {again}.</p></Section>;
  }
  const offers = furtherFor(player);
  const unlink = async () => {
    const left = await api.unlink();
    invalidate('');
    provide('player', left);
    setPlayer(left);
    keepSought(null);
    showToast(`${player.username} is unlinked, and its games are gone from here.`);
  };
  return (
    <>
      <Section title={`Your ${SITE_NAME[player.site]} account`}>
        <Setting title={player.username} about={fetchingAt(job, player.fetched_at, zone)}>
          <Btn look="quiet" busy={going} onClick={() => void refreshGames()}>Look for new games</Btn>
        </Setting>
        <Setting title={going && player.games === 0 ? 'Your games are on the way' : plural(player.games, 'game')} about={sinceWords(player.since)}>
          {player.since && player.since > EARLIEST ? <Btn look="quiet" disabled={going} onClick={() => setAsking('older')}>Bring in older ones</Btn> : null}
        </Setting>
        {player.games > 0 ? (
          <Setting title={seenWords(player)} about={offers.length > 0 ? 'The newest ones first' : 'You can open any other one yourself'}>
            {offers.length > 0 ? <Btn look="quiet" disabled={going} onClick={() => setAsking('more')}>Look at more</Btn> : null}
          </Setting>
        ) : null}
        <Setting title="Another account?" about={again ? `You can link one ${again}` : 'Unlink this one first'}>
          <Btn look="quiet" onClick={() => setAsking('unlink')}>Unlink</Btn>
        </Setting>
      </Section>
      {asking === 'unlink' ? <Question {...unlinking(player)} yes="Unlink" no="Keep it" onYes={unlink} onClose={close} /> : null}
      {asking === 'more' && offers.length > 0 ? <More offers={offers} seen={player.analysed_of_kind} onClose={close} /> : null}
      {asking === 'older' && player.since ? <Older since={player.since} zone={zone} onClose={close} /> : null}
    </>
  );
}

function More({ offers, seen, onClose }: { readonly offers: readonly Offer[]; readonly seen: number; readonly onClose: () => void }) {
  const [count, setCount] = useState(offers[0]!.count);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const look = ({ currentTarget }: { readonly currentTarget: Element }) => {
    const window = currentTarget.closest('dialog');
    setBusy(true);
    lookAtMore(count).then(
      () => window?.close(),
      (error: unknown) => {
        setBusy(false);
        setProblem(messageOf(error));
      },
    );
  };
  return (
    <Over label="Look at more games" className="link-up" onClose={onClose}>
      <h2>How many of your games shall I look at?</h2>
      <p>{seen === 0 ? 'I begin with the newest.' : `I have looked at ${seen} already, and only the others take time.`} You can close the page meanwhile.</p>
      <Counts offers={offers} chosen={count} onChoose={setCount} />
      {problem ? <p className="problem" role="alert">{problem}</p> : null}
      <div className="acts">
        <Btn look="ink" busy={busy} onClick={look}>Look at them</Btn>
        <Btn onClick={closeOver}>Cancel</Btn>
      </div>
    </Over>
  );
}

function Older({ since, zone, onClose }: { readonly since: string; readonly zone: string; readonly onClose: () => void }) {
  const days = useDays(zone, since);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const bring = ({ currentTarget }: { readonly currentTarget: Element }) => {
    if (days.day === null) return setProblem(`Which day? Choose one from ${dateOf(EARLIEST)} on that is before ${dateOf(since)}.`);
    const window = currentTarget.closest('dialog');
    setBusy(true);
    bringOlder(days.day).then(
      () => window?.close(),
      (error: unknown) => {
        setBusy(false);
        setProblem(messageOf(error));
      },
    );
  };
  return (
    <Over label="Bring in older games" className="link-up" onClose={onClose}>
      <h2>From which day?</h2>
      <p>I have your games from {dateOf(since)} on.</p>
      <Days days={{ ...days, choose: (choice) => {
        setProblem(null);
        days.choose(choice);
      } }} missing={problem !== null && days.day === null} />
      {problem ? <p className="problem" role="alert">{problem}</p> : null}
      <div className="acts">
        <Btn look="ink" busy={busy} onClick={bring}>Bring them in</Btn>
        <Btn onClick={closeOver}>Cancel</Btn>
      </div>
    </Over>
  );
}
