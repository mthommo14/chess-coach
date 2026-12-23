import { useSite } from '@/api/site';
import { usePlayers } from '@/features/players/usePlayers';
import { signOut } from '@/features/signin/SignInGate';

import { usePlayer } from '../drive/data';
import { plural } from '../format';
import { showToast } from '../toast';
import { Btn } from '../ui';
import { Looks } from './AppearanceLibrary';
import { Rows, Section } from './Page';

/** Where the licences of everything in the app are, and what the app is. */
const ABOUT = '/about.html';

const leave = () => void signOut().catch(() => showToast('You are still signed in. Try again.', { tone: 'error' }));

export function You() {
  const { players, loaded, choose } = usePlayers();
  const { hosted } = useSite();
  const { data } = usePlayer();
  const nameOf = (player: { readonly name: string | null; readonly username: string }) => player.name || player.username || 'You';
  return (
    <>
      <h1 className="lead">{loaded ? nameOf(loaded) : 'You'}</h1>
      {data ? <p className="about">{plural(data.games, 'game')}, and I have looked at {data.analysed_games} of them.</p> : null}
      {players.length > 1 ? (
        <Section title="Players">
          <Rows label="Players" rows={players.map((player) => ({ id: player.id, title: nameOf(player), detail: player.username, current: player.id === loaded?.id, onClick: () => choose(player.id) }))} />
        </Section>
      ) : null}
      <Looks />
      <div className="acts">
        <Btn onClick={() => window.open(ABOUT, '_blank', 'noopener')}>About and licences</Btn>
        {hosted ? <Btn onClick={leave}>Sign out</Btn> : null}
      </div>
    </>
  );
}
