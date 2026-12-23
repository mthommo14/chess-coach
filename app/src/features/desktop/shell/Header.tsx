import { useSite } from '@/api/site';
import { usePlayers } from '@/features/players/usePlayers';
import { signOut } from '@/features/signin/SignInGate';

import { setAppearance } from '../appearance';
import { Lockup } from '../Brand';
import { Icon } from '../Icon';
import { useScheme } from '../scheme';
import { useWorkspace } from '../store/workspace';
import { showToast } from '../toast';
import { IconBtn, MenuBtn, type MenuItem } from '../ui';
import { PLACES, visit } from './places';

/** Where the licences of everything in the app are, and what the app is. */
export const ABOUT = '/about.html';

const leave = () => void signOut().catch(() => showToast('You are still signed in. Try again.', { tone: 'error' }));

export function Header({ onSearch }: { readonly onSearch: () => void }) {
  const { library } = useWorkspace();
  const scheme = useScheme();
  const turn = { icon: scheme === 'dark' ? 'sun' : 'moon', label: scheme === 'dark' ? 'Light theme' : 'Dark theme', run: () => setAppearance({ theme: scheme === 'dark' ? 'light' : 'dark' }) } as const;
  const menu: MenuItem[] = [
    ...PLACES.map((place) => ({ id: place.label, label: place.label, icon: place.icon, on: place.view === library, run: () => visit(place.view) })),
    { id: 'search', label: 'Search', icon: 'search', run: onSearch },
    { id: 'look', label: 'Appearance', icon: 'palette', run: () => visit('appearance') },
    { id: 'theme', ...turn },
  ];
  return (
    <header className="top">
      <MenuBtn bare title="Menu" label="Menu" className="icon-btn phone" items={menu}>
        <Icon name="menu" />
      </MenuBtn>
      <Lockup />
      <nav aria-label="Main">
        {PLACES.map((place) => (
          <button key={place.label} type="button" aria-current={place.view === library ? 'page' : undefined} onClick={() => visit(place.view)}>
            {place.label}
          </button>
        ))}
      </nav>
      <div className="tools">
        <IconBtn icon="search" label="Search" hotkey="Ctrl K" onClick={onSearch} />
        <IconBtn icon="palette" label="Appearance" className={library === 'appearance' ? 'on' : ''} onClick={() => visit(library === 'appearance' ? null : 'appearance')} />
        <IconBtn icon={turn.icon} label={turn.label} onClick={turn.run} />
      </div>
      <Account />
    </header>
  );
}

/** Whose games are loaded, and the others there are. */
function Account() {
  const { players, loaded, choose } = usePlayers();
  const { hosted } = useSite();
  const name = loaded?.username || 'Account';
  const items: MenuItem[] = [
    ...players.map((player) => ({ id: player.id, label: player.username || (player.name ?? 'No username'), on: player.id === loaded?.id, run: () => choose(player.id) })),
    { id: 'about', label: 'About and licences', icon: 'info', run: () => void window.open(ABOUT, '_blank', 'noopener') },
    ...(hosted ? [{ id: 'out', label: 'Sign out', icon: 'log-out' as const, run: leave }] : []),
  ];
  return (
    <MenuBtn title="Chess.com" label={`Account: ${name}`} className="profile" items={items}>
      <Icon name="user" />
      <span className="clip">{name}</span>
      <Icon name="chevron-down" />
    </MenuBtn>
  );
}
