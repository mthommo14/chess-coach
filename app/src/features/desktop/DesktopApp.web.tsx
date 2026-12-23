import './desktop.css';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { useSite } from '@/api/site';
import { PieceSetContext } from '@/features/board/Board';
import { useChat } from '@/features/chat/ChatProvider';
import { ThemeContext } from '@/theme/ThemeProvider';

import { AiGamesScreen } from './AiGamesScreen';
import { setAppearance, useAppearance } from './appearance';
import { AppearanceScreen } from './AppearanceScreen';
import { CoachScreen } from './CoachScreen';
import { useCommandKeys, useCommands } from './commands';
import { PIECE_SETS, PieceSprite } from './DeskBoard';
import { boardSquare } from './focus';
import { GamesScreen } from './GamesScreen';
import { deskLayout, DESKTOP_MIN_WIDTH } from './geometry';
import { Icon } from './Icon';
import { resumeJobs } from './jobs';
import { leave } from './leave';
import { invalidate } from './resource';
import { LessonScreen } from './LessonScreen';
import { OpeningsScreen } from './OpeningsScreen';
import { Palette } from './Palette';
import { cssVariables, desktopColors } from './palette';
import { PlayScreen } from './PlayScreen';
import { ProgressScreen } from './ProgressScreen';
import { PuzzlesScreen } from './PuzzlesScreen';
import { APP_NAME, Rail } from './Rail';
import { ReviewScreen } from './ReviewScreen';
import { useRoute, type Route, type View } from './route';
import { useScheme } from './scheme';
import { SolveScreen } from './SolveScreen';
import { Tip } from './Tip';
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

const TITLES: Record<View, string> = {
  coach: 'Coach', games: 'Games', 'ai-games': 'AI vs AI', review: 'Game review', play: 'Play from here', puzzles: 'Puzzles', solve: 'Puzzles',
  openings: 'Openings', lesson: 'Lesson', progress: 'Progress', appearance: 'Appearance',
};

export function DesktopApp() {
  const { width, height } = useWindowDimensions();
  const look = useAppearance();
  const scheme = useScheme();
  const route = useRoute();
  const { hosted } = useSite();
  const layout = useMemo(() => deskLayout(width, height, look.size / 100, look.folded), [width, height, look.size, look.folded]);
  const theme = useMemo(() => ({ scheme, colors: desktopColors(scheme, look.board) }), [scheme, look.board]);
  const variables = useMemo(() => cssVariables(scheme, look.board), [scheme, look.board]);

  const sizes = Object.fromEntries((['rail', 'dock', 'pad'] as const).map((name) => [`--${name}`, `${layout[name]}px`]));

  const [searching, setSearching] = useState(false);
  useCommandKeys();
  useCommands([
    { name: scheme === 'dark' ? 'Light theme' : 'Dark theme', icon: scheme === 'dark' ? 'sun' : 'moon', key: 'T', run: () => setAppearance({ theme: scheme === 'dark' ? 'light' : 'dark' }) },
    { name: 'Search', icon: 'search', key: 'Ctrl K', run: () => setSearching(true) },
    { name: look.folded ? 'Show the sidebar' : 'Hide the sidebar', icon: 'panel-left', key: 'Ctrl B', run: () => setAppearance({ folded: !look.folded }) },
    ...(hosted ? [{ name: 'Sign out', icon: 'log-out', run: leave } as const] : []),
  ]);

  useEffect(resumeJobs, []);
  useCoachsWork();
  useEffect(() => {
    document.title = `${TITLES[route.view]} | ${APP_NAME}`;
  }, [route.view]);
  // The page behind the shell shows while a window is resized or overscrolled.
  useLayoutEffect(() => {
    const { body } = document;
    const before = body.style.backgroundColor;
    body.style.backgroundColor = variables['--ground']!;
    document.documentElement.style.colorScheme = scheme;
    return () => {
      body.style.backgroundColor = before;
      document.documentElement.style.colorScheme = '';
    };
  }, [variables, scheme]);

  return (
    <ThemeContext value={theme}>
      <PieceSetContext value={PIECE_SETS[look.pieces]}>
        <DeskContext value={layout}>
          <div
            className="cc"
            data-theme={scheme}
            data-narrow={layout.narrow || undefined}
            style={{ ...variables, ...sizes }}
          >
            <Skips view={route.view} />
            <PieceSprite set={look.pieces} />
            <Rail route={route} onSearch={() => setSearching(true)} />
            <Main route={route} />
            <Toaster />
            <Tip />
            {searching ? <Palette onClose={() => setSearching(false)} /> : null}
          </div>
        </DeskContext>
      </PieceSetContext>
    </ThemeContext>
  );
}

/** What scrolls on the screen showing: the list beside a dock, or else the whole page. */
const scroller = (main: HTMLElement) => main.querySelector<HTMLElement>('.screen:not([inert]) .work > .page') ?? main;

function Main({ route }: { readonly route: Route }) {
  const main = useRef<HTMLElement>(null);
  const onCoach = route.view === 'coach';
  // The address of the AI games gains the game once it is played, so that screen tells its games apart itself.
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
    case 'ai-games':
      return <AiGamesScreen id={route.ai ?? null} ply={route.ply} />;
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

function Toaster() {
  const toast = useToast();
  return (
    <div className="toaster" role={toast?.tone === 'error' ? 'alert' : 'status'}>
      {toast ? (
        <div key={toast.id} className={`toast toast-${toast.tone}`}>
          {toast.tone === 'error' ? <Icon name="circle-alert" /> : null}
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}
