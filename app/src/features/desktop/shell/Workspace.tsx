// The web app: a header, the left pane, the board and the coach. It is the same workspace at every width; on a phone
// the left pane and the coach share the space under the board.
import '../desktop.css';
import '../styles/parts.css';
import '../styles/frame.css';
import '../styles/board.css';
import '../styles/left.css';
import '../styles/library.css';
import '../styles/coach.css';
import '../styles/phone.css';

import { useEffect, useLayoutEffect, useMemo, useState, type CSSProperties } from 'react';

import { useAppearance } from '../appearance';
import { Stage } from '../board/Stage';
import { Coach } from '../coach/Coach';
import { Drivers } from '../drive/Drivers';
import { layoutOf } from '../geometry';
import { readAnswersBack } from '../coach/turns';
import { resumeJobs } from '../jobs';
import { LeftPane } from '../left/LeftPane';
import { cssVariables } from '../palette';
import { useScheme } from '../scheme';
import { activeTab, tabNames } from '../store/tabs';
import { useWorkspace } from '../store/workspace';
import { Tip } from '../Tip';
import { ErrorBoundary } from './ErrorBoundary';
import { Header } from './Header';
import { useKeys } from './keys';
import { Search } from './Search';
import { Tabs } from './Tabs';
import { Toaster } from './Toaster';
import { useViewport } from './viewport';

export function Workspace() {
  const { board } = useAppearance();
  const scheme = useScheme();
  const variables = useMemo(() => cssVariables(scheme, board), [scheme, board]);
  // The page behind shows while a window is resized or pulled too far.
  useLayoutEffect(() => {
    document.body.style.backgroundColor = variables['--ground']!;
    document.documentElement.style.colorScheme = scheme;
  }, [variables, scheme]);
  const { width, height, above } = useViewport();
  const layout = layoutOf(width, height);
  const phone = layout.kind === 'phone' || layout.kind === 'side';
  const typing = phone ? above : null;
  const sizes: CSSProperties = {
    ...variables,
    '--left': `${phone ? 0 : width - layout.board - layout.sheet - 72}px`,
    '--dock': `${phone ? 0 : layout.sheet + 8}px`,
    '--size': `${layout.board}px`,
    // The keyboard takes the foot of the window, and the text box stays over it.
    ...(typing ? { height: typing.height, top: typing.top } : {}),
  } as CSSProperties;
  return (
    <div className="cc" data-theme={scheme} data-layout={phone ? 'phone' : width <= 1200 ? 'compact' : 'wide'} data-typing={typing ? '' : undefined} style={sizes}>
      <ErrorBoundary root>
        <Rooms size={layout.board} />
      </ErrorBoundary>
    </div>
  );
}

function Rooms({ size }: { readonly size: number }) {
  const space = useWorkspace();
  const tab = activeTab(space);
  const [searching, setSearching] = useState(false);
  const search = () => setSearching(true);
  useKeys(search);
  useEffect(resumeJobs, []);
  useEffect(readAnswersBack, []);
  const name = tabNames(space.tabs)[space.tabs.indexOf(tab)]!;
  useEffect(() => {
    document.title = `${name} | ChessBrain`;
  }, [name]);
  return (
    <>
      <Drivers />
      <Header onSearch={search} />
      <main className={tab.coachUp ? 'coach-up' : undefined} data-kind={space.library ?? tab.subject.kind}>
        <div className="stage" id="board">
          <Tabs />
          <ErrorBoundary key={tab.id}>
            <Stage size={size} />
          </ErrorBoundary>
        </div>
        <LeftPane />
        <Coach />
      </main>
      <Toaster />
      <Tip />
      {searching ? <Search onClose={() => setSearching(false)} /> : null}
    </>
  );
}
