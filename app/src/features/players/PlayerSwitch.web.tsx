import { useSyncExternalStore } from 'react';

import { choosePlayer, chosenPlayer } from '@/api/player';
import { useSite } from '@/api/site';
import { Icon } from '@/features/desktop/Icon';
import { useTheme } from '@/theme/ThemeProvider';

const never = () => () => undefined;

/**
 * Whose games these are, and the way to someone else's. Nothing at all when there is only one player.
 * It stands on its own: `look` only says where it is, in the menu, in the menu of icons, or on the phone's screens.
 */
export function PlayerSwitch({ look }: { readonly look: 'menu' | 'icon' | 'phone' }) {
  const { players } = useSite();
  const chosen = useSyncExternalStore(never, chosenPlayer, chosenPlayer);
  const { colors } = useTheme();
  if (players.length < 2) return null;
  const now = players.find((player) => player.id === chosen) ?? players[0]!;
  const called = (id: string) => {
    const player = players.find((one) => one.id === id)!;
    return player.name ?? player.username;
  };
  const list = (
    <select
      aria-label="Whose games"
      value={now.id}
      onChange={(event) => choosePlayer(event.target.value === players[0]!.id ? null : event.target.value)}
      style={
        look === 'phone'
          ? { font: 'inherit', fontSize: 16, minHeight: 44, maxWidth: '60%', padding: '0 8px', border: `1px solid ${colors.border}`, borderRadius: 8, background: colors.screen, color: colors.foreground }
          : undefined
      }
    >
      {players.map((player) => (
        <option key={player.id} value={player.id}>
          {called(player.id)}
        </option>
      ))}
    </select>
  );
  if (look === 'phone') {
    return (
      <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '4px 12px', fontFamily: 'system-ui, sans-serif', fontSize: 14, color: colors.foregroundSecondary }}>
        Games of
        {list}
      </label>
    );
  }
  if (look === 'icon') {
    return (
      <span className="player-switch icon-only" data-tip={`Games of ${called(now.id)}`}>
        <Icon name="users" />
        {list}
      </span>
    );
  }
  return (
    <label className="player-switch">
      <small className="nowrap">Games of</small>
      <span className="select grow">
        {list}
        <Icon name="chevron-down" />
      </span>
    </label>
  );
}
