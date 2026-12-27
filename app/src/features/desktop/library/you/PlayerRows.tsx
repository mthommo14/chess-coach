// Everybody who is here, as the way from one to another.
import { usePlayers } from '@/features/players/usePlayers';

import { Rows } from '../Page';
import { detailOf } from './words';

export function PlayerRows() {
  const { players, loaded, choose } = usePlayers();
  return (
    <Rows
      label="Who plays here"
      rows={players.map((one) => ({
        id: one.id,
        title: one.name || one.username || (one.id === loaded?.id ? 'You' : 'Somebody without a name'),
        detail: detailOf(one),
        end: one.id === loaded?.id ? 'Here now' : undefined,
        current: one.id === loaded?.id,
        onClick: () => choose(one.id),
      }))}
    />
  );
}
