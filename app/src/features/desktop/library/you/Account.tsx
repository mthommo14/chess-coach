// The account of somebody who has none here yet, asked for as on the first visit: the name here, and "is this you?" with
// the day in the same window.
import type { PlayerDetails } from '@/api/types';
import { changePlayer } from '@/features/players/change';

import { visit } from '../../drive/actions';
import { followJob } from '../../jobs';
import { LinkUp } from '../../shell/first/LinkUp';
import { NameForm } from '../../shell/first/NameForm';
import { useLink } from '../../shell/first/useLink';
import { Section } from '../Page';

export function AskAccount({ player }: { readonly player: PlayerDetails }) {
  const linking = useLink(undefined, true);
  const { link, turn } = linking;
  return (
    <Section title="Your games" about="I read your public games, and we go through the moments that decided them. No password needed.">
      <NameForm linking={linking} look="quiet" />
      {link.account ? (
        <LinkUp
          start={link}
          zone={player.time_zone}
          onTake={async ({ site, username }, since) => {
            const { job } = await changePlayer({ site, username, ...(since ? { since } : {}) });
            if (job) followJob(job);
            // Where they come in, and where it says how far that is.
            visit('games');
          }}
          onClose={() => turn({ ...link, account: null })}
        />
      ) : null}
    </Section>
  );
}
