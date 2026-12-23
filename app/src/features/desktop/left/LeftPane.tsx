// The left pane: Stockfish at the top, then one tool at a time behind a switch. A library takes the first tool's place
// and nothing else moves.
import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

import { AppearanceLibrary } from '../library/AppearanceLibrary';
import { GamesLibrary } from '../library/GamesLibrary';
import { OpeningsLibrary } from '../library/OpeningsLibrary';
import { ProgressLibrary } from '../library/ProgressLibrary';
import { SetsLibrary } from '../library/SetsLibrary';
import { ErrorBoundary } from '../shell/ErrorBoundary';
import type { LibraryView, Pane, Tab } from '../store/model';
import { activeTab, choosePane } from '../store/tabs';
import { useWorkspace, workspace } from '../store/workspace';
import { EngineStrip } from './EngineStrip';
import { EngineTool } from './EngineTool';
import { LessonTool } from './LessonTool';
import { showCurrentMove } from './MoveTable';
import { MovesTool } from './MovesTool';
import { PlayTool } from './PlayTool';
import { PuzzleTool } from './PuzzleTool';
import { ReviewTool } from './ReviewTool';
import { ShowTool } from './ShowTool';
import { TrialTool } from './TrialTool';

const TOOL = { play: 'Play', game: 'Review', puzzles: 'Puzzle', lesson: 'Lesson' } as const;
const LIBRARY: Record<LibraryView, string> = { games: 'Games', puzzles: 'Puzzles', openings: 'Openings', progress: 'Progress', appearance: 'Appearance' };

const LIBRARIES: Record<LibraryView, () => ReactNode> = {
  games: () => <GamesLibrary />,
  puzzles: () => <SetsLibrary />,
  openings: () => <OpeningsLibrary />,
  progress: () => <ProgressLibrary />,
  appearance: () => <AppearanceLibrary />,
};

function Tool({ tab }: { readonly tab: Tab }) {
  if (tab.show) return <ShowTool show={tab.show} tab={tab} />;
  if (tab.trial) return <TrialTool tab={tab} trial={tab.trial} />;
  switch (tab.subject.kind) {
    case 'play':
      return <PlayTool tab={tab} />;
    case 'game':
      return <ReviewTool tab={tab} />;
    case 'puzzles':
      return <PuzzleTool tab={tab} />;
    case 'lesson':
      return <LessonTool tab={tab} />;
  }
}

/** Where each pane had been scrolled to, for as long as the page is open. */
const places = new Map<string, number>();

export function LeftPane() {
  const space = useWorkspace();
  const tab = activeTab(space);
  const { library } = space;
  const body = tab.pane === 'moves' ? <MovesTool tab={tab} /> : tab.pane === 'engine' ? <EngineTool tab={tab} /> : library ? LIBRARIES[library]() : <Tool tab={tab} />;
  const place = tab.pane === 'tool' && library ? library : `${tab.id} ${tab.pane} ${tab.show ? 'show' : tab.trial ? 'trial' : ''}`;
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!panel.current) return;
    panel.current.scrollTop = places.get(place) ?? 0;
    showCurrentMove(panel.current);
  }, [place]);
  // On a short phone, where all of it scrolls, a library comes up over the board, and the board comes back into view
  // for what is opened from it or shown on it.
  const covered = tab.pane === 'tool' && library !== null;
  const scene = `${tab.id} ${covered} ${tab.show !== null}`;
  useLayoutEffect(() => {
    const page = panel.current?.closest('main');
    if (page) page.scrollTop = covered ? page.querySelector<HTMLElement>('.modes')!.offsetTop - page.offsetTop - 10 : 0;
  }, [scene, covered]);
  return (
    <div className="left">
      <EngineStrip />
      <Switch tab={tab} first={library ? LIBRARY[library] : TOOL[tab.subject.kind]} />
      <section ref={panel} id="tool" role="tabpanel" aria-label={tab.pane === 'tool' ? (library ? LIBRARY[library] : TOOL[tab.subject.kind]) : tab.pane === 'moves' ? 'Moves' : 'Engine'} onScroll={(event) => places.set(place, event.currentTarget.scrollTop)}>
        <ErrorBoundary key={place}>{body}</ErrorBoundary>
      </section>
    </div>
  );
}

function Switch({ tab, first }: { readonly tab: Tab; readonly first: string }) {
  const panes: readonly { readonly id: Pane | 'coach'; readonly name: string }[] = [
    { id: 'tool', name: first },
    { id: 'moves', name: 'Moves' },
    { id: 'engine', name: 'Engine' },
    // A phone has no column for the coach.
    { id: 'coach', name: 'Coach' },
  ];
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>('button')].filter((one) => one.offsetParent !== null);
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const next = buttons[(to + buttons.length) % buttons.length]!;
    next.focus();
    next.click();
  };
  return (
    <div className="modes" role="tablist" aria-label="Tools" onKeyDown={onKeyDown}>
      {panes.map(({ id, name }) => {
        // Beside the board the coach always shows, so there its tab is not there to be on.
        const on = id === tab.pane;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            className={`${id === 'coach' ? 'phone' : ''}${on ? ' selected' : ''}${id === 'coach' && tab.coachUp ? ' up' : ''}`}
            aria-selected={on}
            aria-controls="tool"
            tabIndex={on ? 0 : -1}
            onClick={() => workspace.update((space) => choosePane(space, id))}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}
