// The question before somebody is removed. What happens can be undone, and the page that opens after it offers that.
import { useState } from 'react';

import { api } from '@/api/client';
import { choosePlayer } from '@/api/player';
import type { Player, PlayerDetails } from '@/api/types';
import { noteRemoved } from '@/features/players/removed';
import { choiceOf } from '@/features/players/usePlayers';

import { messageOf } from '../../drive/walks';
import { closeOver, Over } from '../../shell/Over';
import { Btn } from '../../ui';
import { removing } from './words';

/** Mounted while it is open. `others` are who is here besides them: the first of them comes on. */
export function Remove({ player, others, onClose }: { readonly player: PlayerDetails; readonly others: readonly Player[]; readonly onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { asks, says } = removing(player);
  const remove = () => {
    setBusy(true);
    setProblem(null);
    api.removePlayer().then(
      ({ id }) => {
        noteRemoved(id);
        choosePlayer(others[0] ? choiceOf(others[0].id) : null);
      },
      (error: unknown) => {
        setBusy(false);
        setProblem(messageOf(error));
      },
    );
  };
  return (
    <Over label={asks} className="remove" onClose={onClose}>
      <h2>{asks}</h2>
      <p>{says}</p>
      {problem ? <p className="problem" role="alert">{problem}</p> : null}
      <div className="acts">
        <Btn look="ink" busy={busy} onClick={remove}>Remove</Btn>
        <Btn onClick={closeOver}>Keep</Btn>
      </div>
    </Over>
  );
}
