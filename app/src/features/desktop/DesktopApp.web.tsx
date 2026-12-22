import './desktop.css';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { PieceSetContext } from '@/features/board/Board';
import { useChat } from '@/features/chat/ChatProvider';
import { ThemeContext } from '@/theme/ThemeProvider';

import { setAppearance, useAppearance } from './appearance';
import { AppearanceScreen } from './AppearanceScreen';
import { CoachScreen } from './CoachScreen';
import { Signature } from './Brand';
import { PIECE_SETS, PieceSprite } from './DeskBoard';
import { boardSquare } from './focus';
import { GamesScreen } from './GamesScreen';
import { deskLayout, DESKTOP_MIN_WIDTH } from './geometry';
import { resumeJobs } from './jobs';
import { invalidate } from './resource';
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
import { DeskContext } from './ui';

/** Whether the window is wide enough for the desktop workspace. */
export function useIsDesktop(): boolean {
  return useWindowDimensions().width >= DESKTOP_MIN_WIDTH;
}

/** Light or dark as picked in Appearance, so a window made narrow keeps it. */
export function useChosenScheme(): 'light' | 'dark' | null {
  return useAppearance().theme;
}

const APP_NAME = 'C2-D2 Chess Coach';
const RAIL: readonly { readonly view: View; readonly label: string; readonly holds: readonly View[] }[] = [
  { view: 'coach', label: 'Coach', holds: ['coach'] },
  { view: 'games', label: 'Games', holds: ['games', 'review'] },
  { view: 'puzzles', label: 'Puzzles', holds: ['puzzles', 'solve'] },
  { view: 'openings', label: 'Openings', holds: ['openings', 'lesson'] },
  { view: 'progress', label: 'Progress', holds: ['progress'] },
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

  const sizes = Object.fromEntries((['rail', 'bar', 'dock', 'pad', 'strip'] as const).map((name) => [`--${name}`, `${layout[name]}px`]));

  useEffect(resumeJobs, []);
  useCoachsWork();
  useEffect(() => {
    document.title = `${TITLES[route.view]} | ${APP_NAME}`;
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
      <PieceSetContext value={PIECE_SETS[look.pieces]}>
        <DeskContext value={layout}>
          <div
            className="cc"
            data-theme={scheme}
            style={{ ...variables, ...sizes }}
          >
            <Skips view={route.view} />
            <PieceSprite set={look.pieces} />
            <Rail route={route} />
            <Main route={route} />
            <Toaster wide={route.view === 'games'} />
          </div>
        </DeskContext>
      </PieceSetContext>
    </ThemeContext>
  );
}

/** What scrolls on the screen showing: the list beside a dock, or else the whole page. */
const scroller = (main: HTMLElement) => main.querySelector<HTMLElement>('.screen:not([inert]) .catalog') ?? main;

function Main({ route }: { readonly route: Route }) {
  const main = useRef<HTMLElement>(null);
  const onCoach = route.view === 'coach';
  const place = `${route.view}:${route.game ?? route.set ?? route.lesson ?? ''}`;
  const first = useRef(true);
  // Lists come back to where they were left; anything else starts at its top, with the title in focus.
  const offsets = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const box = main.current!;
    scroller(box).scrollTop = offsets.current.get(place) ?? 0;
    if (!first.current && route.view !== 'coach') box.querySelector<HTMLElement>('.screen:not([inert]) h1')?.focus({ preventScroll: true });
    first.current = false;
    // Only a change of place moves the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place]);

  return (
    <main
      id="main"
      ref={main}
      tabIndex={-1}
      onScrollCapture={(event) => {
        const box = event.target as HTMLElement;
        if (box === scroller(event.currentTarget)) offsets.current.set(place, box.scrollTop);
      }}
    >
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

/** The coach can make sets and lessons and start an analysis, so what is kept is out of date once it has answered. */
function useCoachsWork() {
  const { state } = useChat();
  const busy = state.turn.status !== 'idle';
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !busy) {
      for (const prefix of ['sets', 'lesson', 'progress']) invalidate(prefix);
      resumeJobs();
    }
    was.current = busy;
  }, [busy]);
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
  const news = fresh ? 'New position' : working ? 'Working' : null;
  const holds = (views: readonly View[]) => views.includes(route.view) || (route.view === 'play' && views.includes(route.game ? 'games' : 'coach'));
  return (
    <nav className="rail" aria-label="Main">
      <a
        className="signature"
        href="/"
        aria-label={APP_NAME}
        onClick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey) return;
          event.preventDefault();
          navigate({ view: 'coach' });
        }}
      >
        <Signature />
      </a>
      <div className="nav">
        {RAIL.map((item) => (
          <Destination key={item.view} view={item.view} label={item.label} on={holds(item.holds)} news={item.view === 'coach' ? news : null} />
        ))}
      </div>
      <div className="prefs">
        <Destination view="appearance" label="Appearance" on={route.view === 'appearance'} />
        <button type="button" className="dest" onClick={() => setAppearance({ theme: other })}>
          {other === 'dark' ? 'Dark theme' : 'Light theme'}
        </button>
      </div>
      <div className="profile">
        <b className="clip">{profile ? profile.player.name || 'You' : ''}</b>
        <small className="clip">{connection === 'unreachable' ? 'Offline' : profile?.player.rapid_rating ? `${profile.player.rapid_rating} rapid` : ' '}</small>
      </div>
    </nav>
  );
}

function Destination(props: { readonly view: View; readonly label: string; readonly on: boolean; readonly news?: 'New position' | 'Working' | null }) {
  const { news } = props;
  return (
    <button
      type="button"
      className="dest"
      aria-current={props.on ? 'page' : undefined}
      aria-label={news ? `${props.label}, ${news.toLowerCase()}` : undefined}
      onClick={() => navigate({ view: props.view })}
    >
      {props.label}
      {news ? <i className={`news${news === 'Working' ? ' news-busy' : ''}`} title={news} /> : null}
    </button>
  );
}

/** The first stops of the Tab key: past the rail, and past the board. */
function Skips({ view }: { readonly view: View }) {
  const board = !['games', 'puzzles', 'openings', 'progress'].includes(view);
  const skip = (label: string, find: () => HTMLElement | null) => (
    <button type="button" className="skip" onClick={() => find()?.focus({ preventScroll: true })}>
      {label}
    </button>
  );
  return (
    <>
      {board ? skip('Skip to board', boardSquare) : skip('Skip to the content', () => document.getElementById('main'))}
      {view === 'games' ? null : skip('Skip to panel', () => document.querySelector('.screen:not([inert]) .dock'))}
    </>
  );
}

function Toaster({ wide }: { readonly wide: boolean }) {
  const toast = useToast();
  return (
    <div className={`toaster${wide ? ' toaster-wide' : ''}`} role={toast?.tone === 'error' ? 'alert' : 'status'}>
      {toast ? (
        <div key={toast.id} className={`toast toast-${toast.tone}`}>
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}
