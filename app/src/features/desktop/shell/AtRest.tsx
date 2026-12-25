// What stands around the places in the menu of the pill: a picture of where the one that is meant leads, and under them the
// way to a new thread, to all boards, and the switches that everybody looks for.
import { setAppearance, turnEngine, useAppearance, wornColor } from '../appearance';
import { useAiGames, useBrilliant, useEncyclopedia, usePath, useProgress, useSets, useTraining, useWalks } from '../drive/data';
import { useGames } from '../games';
import { Icon, type IconName } from '../Icon';
import { SmallBoard } from '../Mini';
import { useScheme } from '../scheme';
import { usePick } from '../store/pick';
import { colorToCome } from '../store/threads';
import { glanceAt } from './glances';
import { PLACE_KEYS, type Goes } from './places';

/** The board that waits there, and one true sentence. */
export function Picture({ goes }: { readonly goes: Goes }) {
  const known = {
    games: useGames().data ?? undefined,
    training: useTraining().data ?? undefined,
    brilliant: useBrilliant().data ?? undefined,
    sets: useSets().data ?? undefined,
    walks: useWalks().data ?? undefined,
    path: usePath().data ?? undefined,
    encyclopedia: useEncyclopedia().data ?? undefined,
    progress: useProgress().data ?? undefined,
    ai: useAiGames().data ?? undefined,
  };
  // The wood that a thread about it would have, as on the pages.
  const wood = wornColor(useAppearance(), usePick(colorToCome));
  const { fen, flip, says } = glanceAt(goes, known);
  return (
    <div className="picture" data-thread={wood}>
      <SmallBoard fen={fen} flip={flip} />
      <p>{says}</p>
    </div>
  );
}

/** `onGo` closes the menu before it leads away. */
export function Foot({ here, touch, onGo, onHome, onBoards, onYou }: {
  readonly here: Goes | null;
  /** There is no keyboard whose letters could be shown. */
  readonly touch: boolean;
  readonly onGo: (what: () => void) => void;
  readonly onHome: () => void;
  readonly onBoards: () => void;
  readonly onYou: () => void;
}) {
  const { sounds, engine } = useAppearance();
  const dark = useScheme() === 'dark';
  const word = (icon: IconName, label: string, letter: string, what: () => void, current = false) => (
    <button type="button" data-tip={label} data-key={touch ? undefined : letter} aria-current={current || undefined} onClick={() => onGo(what)}>
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );
  const only = (icon: IconName, label: string, what: () => void) => (
    <button type="button" className="only" aria-label={label} data-tip={label} onClick={what}>
      <Icon name={icon} />
    </button>
  );
  return (
    <div className="menu-foot">
      {word('house', 'Start', 'S', onHome)}
      {/* Six of them stand in one line on a phone. */}
      {word('layout-grid', touch ? 'Boards' : 'All boards', 'B', onBoards)}
      <i />
      {only(engine ? 'chances' : 'chances-off', engine ? 'Engine off' : 'Engine on', turnEngine)}
      {only(dark ? 'sun' : 'moon', dark ? 'Light' : 'Dark', () => setAppearance({ theme: dark ? 'light' : 'dark' }))}
      {only(sounds ? 'volume-2' : 'volume-x', sounds ? 'Sounds off' : 'Sounds on', () => setAppearance({ sounds: !sounds }))}
      {word('user', 'You', PLACE_KEYS.you, onYou, here === 'you')}
    </div>
  );
}
