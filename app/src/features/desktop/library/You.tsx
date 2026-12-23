// The page about the player: who they are and how well they play, how the app looks and how the coach behaves. The board
// beside it shows every choice at once.
import '../styles/you.css';

import { useRef, useState } from 'react';

import { NEWCOMER_URL } from '@/api/player';
import { useSite } from '@/api/site';
import { calledOf, usePlayers } from '@/features/players/usePlayers';
import { signOut } from '@/features/signin/SignInGate';

import { visit } from '../drive/actions';
import { usePlayer } from '../drive/data';
import { refreshGames } from '../games';
import { isGoing, useJobs } from '../jobs';
import { reload } from '../resource';
import { useWorkspace } from '../store/workspace';
import { showToast } from '../toast';
import { Btn, Failed } from '../ui';
import { useArrival } from './arrive';
import { Page, Rows, Section } from './Page';
import { useExampleBoard } from './you/board';
import { Change } from './you/Change';
import { InMind } from './you/InMind';
import { Looks } from './you/Looks';
import { Remove } from './you/Remove';
import { Removed } from './you/Removed';
import { detailOf, fetchingWords, gamesWords, LEVEL_NAME, levelWords } from './you/words';

const CHANGE = 'change';
/** Where the licences of everything in the app are, and what the app is. */
const ABOUT = '/about.html';

const leave = () => void signOut().catch(() => showToast('You are still signed in. Try again.', { tone: 'error' }));

export function You() {
  const { at } = useWorkspace();
  const place = useRef<HTMLDivElement>(null);
  const arrival = useArrival(at, place);
  return (
    <div ref={place} className="you" {...arrival}>
      {at === CHANGE ? <Change /> : <Mine />}
    </div>
  );
}

function Mine() {
  useExampleBoard();
  const { players, loaded, choose } = usePlayers();
  const { hosted } = useSite();
  const { data: player, error } = usePlayer();
  const job = useJobs().find(({ kind }) => kind !== 'game') ?? null;
  const [removing, setRemoving] = useState(false);
  const others = players.filter(({ id }) => id !== loaded?.id);
  const change = () => visit('you', CHANGE);
  const look = () => {
    if (!job || !isGoing(job)) void refreshGames();
  };

  const rows = [
    // Only this computer can fetch games.
    ...(player?.site && !hosted ? [{ id: 'look', title: 'Look for new games', detail: fetchingWords(job, player.fetched_at), onClick: look }] : []),
    ...(player ? [{ id: 'level', title: 'Your level', end: LEVEL_NAME[player.level.name], onClick: change }] : []),
    // Who was set up by hand is taken away by hand.
    ...(player?.added_here && !hosted ? [{ id: 'remove', title: 'Remove this player', detail: 'You can bring them back on this page', onClick: () => setRemoving(true) }] : []),
    { id: 'about', title: 'About and licences', onClick: () => void window.open(ABOUT, '_blank', 'noopener') },
    ...(hosted ? [{ id: 'out', title: 'Sign out', onClick: leave }] : []),
  ];
  return (
    <>
      <Page
        lead={loaded ? calledOf(loaded) : 'You'}
        about={player ? [levelWords(player), gamesWords(player)].filter(Boolean).join(' ') : null}
        acts={
          <>
            <Btn look="ink" onClick={change}>Change</Btn>
            {hosted ? null : <Btn icon="users" onClick={() => window.location.assign(NEWCOMER_URL)}>Another player</Btn>}
          </>
        }
      >
        {!player && error ? <Failed onRetry={() => reload('player')}>{error}</Failed> : null}
        {others.length > 0 ? (
          <Section title="Who plays here">
            <Rows
              label="Who plays here"
              rows={players.map((one) => ({
                id: one.id,
                title: one.name || one.username || (one.id === loaded?.id ? 'You' : 'Somebody without a name'),
                detail: detailOf(one),
                current: one.id === loaded?.id,
                onClick: () => choose(one.id),
              }))}
            />
          </Section>
        ) : null}
        <InMind />
        <Looks />
        <Section title="More">
          <Rows label="More" rows={rows} />
        </Section>
        {hosted ? null : <Removed />}
      </Page>
      {removing && player ? <Remove player={player} others={others} onClose={() => setRemoving(false)} /> : null}
    </>
  );
}
