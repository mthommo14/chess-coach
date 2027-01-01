// Who was removed from this computer, each with the way back. There is nothing here while nobody was.
import { useState } from 'react';

import { api } from '@/api/client';
import { choosePlayer } from '@/api/player';
import { choiceOf } from '@/features/players/usePlayers';

import { messageOf } from '../../drive/walks';
import { useResource } from '../../resource';
import { showToast } from '../../toast';
import { Btn, Dots, showing } from '../../ui';
import { Rows, Section } from '../Page';
import { detailOf } from './words';

/** As many as are worth a look at once. */
const FEW = 3;

export function Removed() {
  const { data } = useResource('players:removed', api.removedPlayers);
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  if (!data || data.players.length === 0) return null;
  const back = (id: string) => {
    if (busy) return;
    setBusy(id);
    api.restorePlayer(id).then(
      (player) => choosePlayer(choiceOf(player.id)),
      (error: unknown) => {
        setBusy(null);
        showToast(messageOf(error), { tone: 'error' });
      },
    );
  };
  return (
    <Section title="Removed" about="Everything of theirs is still on this computer.">
      <Rows
        label="Removed"
        rows={(all ? data.players : data.players.slice(0, FEW)).map((one) => {
          const title = one.name || one.username || 'Somebody without a name';
          return { id: one.id, title, detail: detailOf(one), end: busy === one.id ? <Dots /> : 'Bring back', label: `Bring back ${title}`, onClick: () => back(one.id) };
        })}
      />
      {data.players.length > FEW && !all ? <Btn look="quiet" className="more" onClick={showing(() => setAll(true))}>{`All ${data.players.length}`}</Btn> : null}
    </Section>
  );
}
