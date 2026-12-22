import './desktop.css';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { useChat } from '@/features/chat/ChatProvider';
import { ThemeContext } from '@/theme/ThemeProvider';

import { setAppearance, useAppearance } from './appearance';
import { AppearanceScreen } from './AppearanceScreen';
import { CoachScreen } from './CoachScreen';
import { PieceSprite } from './DeskBoard';
import { GamesScreen } from './GamesScreen';
import { deskLayout, DESKTOP_MIN_WIDTH } from './geometry';
import { resumeJobs } from './jobs';
import { LessonScreen } from './LessonScreen';
import { OpeningsScreen } from './OpeningsScreen';
import { cssVariables, desktopColors } from './palette';
import { PlayScreen } from './PlayScreen';
import { ProgressScreen } from './ProgressScreen';
import { PuzzlesScreen } from './PuzzlesScreen';
import { ReviewScreen } from './ReviewScreen';
import { navigate, useRoute, type Route, type View } from './route';
import { useScheme } from './scheme';
import { SolveScreen } from './SolveScreen';
import { useToast } from './toast';
import { DeskContext, Glyph, Logo, type GlyphName } from './ui';

/** Whether the window is wide enough for the desktop workspace. */
export function useIsDesktop(): boolean {
  return useWindowDimensions().width >= DESKTOP_MIN_WIDTH;
}

/** Light or dark as picked in Appearance, so a window made narrow keeps it. */
export function useChosenScheme(): 'light' | 'dark' | null {
  return useAppearance().theme;
}

const RAIL: readonly { readonly view: View; readonly label: string; readonly icon: GlyphName; readonly holds: readonly View[] }[] = [
  { view: 'coach', label: 'Coach', icon: 'coach', holds: ['coach'] },
  { view: 'games', label: 'Games', icon: 'games', holds: ['games', 'review'] },
  { view: 'puzzles', label: 'Puzzles', icon: 'puzzles', holds: ['puzzles', 'solve'] },
  { view: 'openings', label: 'Openings', icon: 'openings', holds: ['openings', 'lesson'] },
  { view: 'progress', label: 'Progress', icon: 'progress', holds: ['progress'] },
];
const TITLES: Record<View, string> = {
  coach: 'Coach', games: 'Games', review: 'Game review', play: 'Play from here', puzzles: 'Puzzles', solve: 'Puzzles',
  openings: 'Openings', lesson: 'Lesson', progress: 'Progress', appearance: 'Appearance',
};

export function DesktopApp() {
  const { width, height } = useWindowDimensions();
  const look = useAppearance();
  const scheme = useScheme();
  const route = useRoute();
  const layout = useMemo(() => deskLayout(width, height, look.size / 100), [width, height, look.size]);
  const theme = useMemo(() => ({ scheme, colors: desktopColors(scheme, look.board) }), [scheme, look.board]);
  const variables = useMemo(() => cssVariables(scheme, look.board), [scheme, look.board]);

  useEffect(resumeJobs, []);
  useEffect(() => {
    document.title = `${TITLES[route.view]} | Chess Coach`;
  }, [route.view]);
  // The page behind the shell shows while a window is resized or overscrolled.
  useLayoutEffect(() => {
    const { body } = document;
    const before = body.style.backgroundColor;
    body.style.backgroundColor = theme.colors.screen;
    document.documentElement.style.colorScheme = scheme;
    return () => {
      body.style.backgroundColor = before;
      document.documentElement.style.colorScheme = '';
    };
  }, [theme, scheme]);

  return (
    <ThemeContext value={theme}>
      <DeskContext value={layout}>
        <div
          className={`cc${layout.labels ? '' : ' cc-narrow'}${layout.short ? ' cc-short' : ''}${layout.tight ? ' cc-tight' : ''}`}
          data-theme={scheme}
          style={{ ...variables, ['--rail' as string]: `${layout.rail}px`, ['--pad' as string]: `${layout.pad}px` }}
        >
          <a className="skip" href="#main">
            Skip to the content
          </a>
          <PieceSprite />
          <Rail route={route} />
          <Main route={route} />
          <Toaster />
        </div>
      </DeskContext>
    </ThemeContext>
  );
}

function Main({ route }: { readonly route: Route }) {
  const main = useRef<HTMLElement>(null);
  const onCoach = route.view === 'coach';
  const place = `${route.view}:${route.game ?? route.set ?? route.lesson ?? ''}`;
  const first = useRef(true);
  // Lists come back to where they were left; anything else starts at its top, with the title in focus.
  const offsets = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const box = main.current!;
    const kept = offsets.current;
    box.scrollTop = kept.get(place) ?? 0;
    if (!first.current && route.view !== 'coach') box.querySelector<HTMLElement>('.screen:not([inert]) h1')?.focus({ preventScroll: true });
    first.current = false;
    return () => {
      kept.set(place, box.scrollTop);
    };
    // Only a change of place moves the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place]);

  return (
    <main id="main" ref={main} tabIndex={-1}>
      <div className={`screen${onCoach ? '' : ' screen-away'}`} inert={!onCoach}>
        <CoachScreen visible={onCoach} />
      </div>
      {onCoach ? null : (
        <div className="screen" key={place}>
          <Screen route={route} />
        </div>
      )}
    </main>
  );
}

function Screen({ route }: { readonly route: Route }) {
  switch (route.view) {
    case 'games':
      return <GamesScreen />;
    case 'review':
      return <ReviewScreen game={route.game!} ply={route.ply} />;
    case 'play':
      return <PlayScreen route={route} />;
    case 'puzzles':
      return <PuzzlesScreen />;
    case 'solve':
      return <SolveScreen set={route.set!} from={route.game ? { game: route.game, ply: route.ply } : null} />;
    case 'openings':
      return <OpeningsScreen />;
    case 'lesson':
      return <LessonScreen id={route.lesson!} />;
    case 'progress':
      return <ProgressScreen />;
    case 'appearance':
      return <AppearanceScreen />;
    case 'coach':
      return null;
  }
}

/** True while the coach has put something on the board that the player has not gone to look at. */
function useNewPosition(onCoach: boolean): boolean {
  const { subscribeBoardEvents } = useChat();
  const [fresh, setFresh] = useState(false);
  if (onCoach && fresh) setFresh(false);
  useEffect(() => (onCoach ? undefined : subscribeBoardEvents(() => setFresh(true))), [onCoach, subscribeBoardEvents]);
  return fresh && !onCoach;
}

function Rail({ route }: { readonly route: Route }) {
  const { profile, state, connection } = useChat();
  const scheme = useScheme();
  const other = scheme === 'dark' ? 'light' : 'dark';
  const fresh = useNewPosition(route.view === 'coach');
  const working = state.turn.status !== 'idle' && route.view !== 'coach';
  const name = profile?.player.name ?? '';
  const holds = (views: readonly View[]) => views.includes(route.view) || (route.view === 'play' && views.includes(route.game ? 'games' : 'coach'));
  const label = (text: string) => ({ 'aria-label': text, 'data-tip-right': text });
  return (
    <nav className="rail" aria-label="Main">
      <div className="brand">
        <Logo />
        <span className="txt">Chess Coach</span>
      </div>
      {RAIL.map((item) => {
        const on = holds(item.holds);
        const news = item.view === 'coach' ? (fresh ? 'New position' : working ? 'Working' : null) : null;
        return (
          <button
            key={item.view}
            type="button"
            className={`rail-item${on ? ' rail-on' : ''}`}
            aria-current={on ? 'page' : undefined}
            onClick={() => navigate({ view: item.view })}
            {...label(news ? `${item.label}, ${news.toLowerCase()}` : item.label)}
          >
            <Glyph name={item.icon} size={20} />
            <span className="txt">{item.label}</span>
            {news ? <span className={`news${news === 'Working' ? ' news-busy' : ''}`} title={news} /> : null}
          </button>
        );
      })}
      <div className="rail-gap" />
      <button
        type="button"
        className={`rail-item${route.view === 'appearance' ? ' rail-on' : ''}`}
        aria-current={route.view === 'appearance' ? 'page' : undefined}
        onClick={() => navigate({ view: 'appearance' })}
        {...label('Appearance')}
      >
        <Glyph name="appearance" size={20} />
        <span className="txt">Appearance</span>
      </button>
      <button type="button" className="rail-item" onClick={() => setAppearance({ theme: other })} {...label(other === 'dark' ? 'Dark theme' : 'Light theme')}>
        <Glyph name={other === 'dark' ? 'moon' : 'sun'} size={20} />
        <span className="txt">{other === 'dark' ? 'Dark theme' : 'Light theme'}</span>
      </button>
      <div className="profile">
        <span className="avatar" aria-hidden>
          {initials(name)}
        </span>
        <span className="txt">
          <b className="clip">{name}</b>
          <small className="clip">{connection === 'unreachable' ? 'Offline' : profile ? `${profile.player.rapid_rating} rapid` : ' '}</small>
        </span>
      </div>
    </nav>
  );
}

function initials(name: string): string {
  const words = name.replace(/^(mr|mrs|ms|dr)\.?\s+/i, '').split(/\s+/);
  return (words[0]?.[0] ?? 'Y').toUpperCase();
}

function Toaster() {
  const toast = useToast();
  return (
    <div className="toaster" role={toast?.tone === 'error' ? 'alert' : 'status'}>
      {toast ? (
        <div key={toast.id} className={`toast toast-${toast.tone}`}>
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}
