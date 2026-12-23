import { useEffect, useState } from 'react';

import { useSite } from '@/api/site';
import { useChat } from '@/features/chat/ChatProvider';
import { PlayerSwitch } from '@/features/players/PlayerSwitch';

import { setAppearance, useAppearance } from './appearance';
import { Lockup, Mark } from './Brand';
import { agoText, familyOf, OUTCOME } from './format';
import { RESULT, useGames } from './games';
import { WIDE_RAIL_FROM } from './geometry';
import { Icon } from './Icon';
import { leave } from './leave';
import { PLACES, type Place } from './places';
import { navigate, type Route } from './route';
import { useScheme } from './scheme';
import { IconBtn, useDesk } from './ui';

export const APP_NAME = 'ChessBrain';
const RECENT = 5;
/** Open or shut for as long as the page is. */
let recentOpen = true;

export function Rail({ route, onSearch }: { readonly route: Route; readonly onSearch: () => void }) {
  const { profile, state, connection } = useChat();
  const { hosted } = useSite();
  const { narrow } = useDesk();
  const { folded } = useAppearance();
  const scheme = useScheme();
  const other = scheme === 'dark' ? 'light' : 'dark';
  const fresh = useNewPosition(route.view === 'coach');
  const working = state.turn.status !== 'idle' && route.view !== 'coach';
  const news = fresh ? 'New position' : working ? 'Working' : null;
  const inside = (place: Place) => place.holds.includes(route.view) || (route.view === 'play' && place.view === (route.game ? 'games' : 'coach'));
  const link = (place: Place) => (
    <Destination key={place.view} place={place} narrow={narrow} on={route.view === place.view ? 'page' : inside(place) ? 'location' : null} news={place.view === 'coach' ? news : null} />
  );
  // A window too small for the words has nothing to unfold.
  const canFold = typeof window !== 'undefined' && window.innerWidth >= WIDE_RAIL_FROM;
  return (
    <nav className="rail" aria-label="Main">
      <div className="brand">
        {narrow && canFold ? null : (
          <a
            href="/"
            aria-label={`${APP_NAME}, go to the coach`}
            onClick={(event) => {
              if (event.ctrlKey || event.metaKey || event.shiftKey) return;
              event.preventDefault();
              navigate({ view: 'coach' });
            }}
          >
            {narrow ? <Mark /> : <Lockup />}
          </a>
        )}
        {canFold ? (
          <IconBtn className={narrow ? '' : 'push'} icon="panel-left" label={folded ? 'Show the sidebar' : 'Hide the sidebar'} hotkey="Ctrl B" onClick={() => setAppearance({ folded: !folded })} />
        ) : null}
      </div>
      <button type="button" className="navlink" aria-label="Search" aria-keyshortcuts="Control+K" data-tip={narrow ? 'Search' : undefined} data-key="Ctrl K" onClick={onSearch}>
        <Icon name="search" />
        {narrow ? null : (
          <>
            <span className="grow">Search</span>
            <kbd>Ctrl K</kbd>
          </>
        )}
      </button>
      {PLACES.filter((place) => place.view !== 'appearance').map(link)}
      {narrow ? null : <Recent game={route.game ?? null} />}
      <div className="rail-base">
        {PLACES.filter((place) => place.view === 'appearance').map(link)}
        <PlayerSwitch look={narrow ? 'icon' : 'menu'} />
        <div className="profile row">
          {narrow ? null : (
            <span className="row grow">
              <span className="clip">{profile ? profile.player.name || 'You' : ''}</span>
              <small className="nowrap">{connection === 'unreachable' ? 'Offline' : profile?.player.rapid_rating ? (
                <>
                  {profile.player.rapid_rating}
                  <span className="rapid"> rapid</span>
                </>
              ) : null}</small>
            </span>
          )}
          {hosted ? <IconBtn icon="log-out" label="Sign out" onClick={leave} /> : null}
          <IconBtn icon={other === 'dark' ? 'moon' : 'sun'} label={other === 'dark' ? 'Dark theme' : 'Light theme'} hotkey="T" onClick={() => setAppearance({ theme: other })} />
        </div>
      </div>
    </nav>
  );
}

function Destination({ place, on, news, narrow }: { readonly place: Place; readonly on: 'page' | 'location' | null; readonly news: 'New position' | 'Working' | null; readonly narrow: boolean }) {
  return (
    <button
      type="button"
      className="navlink"
      aria-current={on ?? undefined}
      aria-label={news ? `${place.label}, ${news.toLowerCase()}` : place.label}
      data-tip={narrow ? place.label : undefined}
      onClick={() => navigate({ view: place.view })}
    >
      <Icon name={place.icon} />
      {narrow ? null : <span>{place.label}</span>}
      {news ? <i className={`news${news === 'Working' ? ' news-busy' : ''}`} title={news} /> : null}
    </button>
  );
}

/** The last few games, a press away from any screen. */
function Recent({ game }: { readonly game: string | null }) {
  const [open, setOpen] = useState(recentOpen);
  const { data } = useGames('all', 0);
  const games = data?.games.slice(0, RECENT) ?? [];
  if (games.length === 0) return null;
  return (
    <>
      <button
        type="button"
        className="recent-title"
        aria-expanded={open}
        onClick={() => {
          recentOpen = !open;
          setOpen(!open);
        }}
      >
        Recent games
        <Icon name="chevron-down" />
      </button>
      {open
        ? games.map((one) => (
            <a
              key={one.id}
              className="recent"
              href={`/?view=review&game=${encodeURIComponent(one.id)}`}
              aria-current={one.id === game ? 'page' : undefined}
              onClick={(event) => {
                if (event.ctrlKey || event.metaKey || event.shiftKey) return;
                event.preventDefault();
                navigate({ view: 'review', game: one.id });
              }}
            >
              <span className="row">
                <span className={`result ${RESULT[one.outcome].tone}`} role="img" aria-label={OUTCOME[one.outcome]}>
                  <Icon name={RESULT[one.outcome].icon} />
                </span>
                <span className="clip">{one.opponent}</span>
                <time className="push" dateTime={one.ended_at}>
                  {agoText(one.ended_at)}
                </time>
              </span>
              <small className="clip">{one.opening ? familyOf(one.opening) : 'Unknown opening'}</small>
            </a>
          ))
        : null}
    </>
  );
}

/** True while the coach has put something on the board that the player has not gone to look at. */
function useNewPosition(onCoach: boolean): boolean {
  const { subscribeBoardEvents } = useChat();
  const [fresh, setFresh] = useState(false);
  if (onCoach && fresh) setFresh(false);
  useEffect(() => (onCoach ? undefined : subscribeBoardEvents(() => setFresh(true))), [onCoach, subscribeBoardEvents]);
  return fresh && !onCoach;
}
