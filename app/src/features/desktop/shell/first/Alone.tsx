// The page before there is an app: the name, a board and the sheet, each where it will be in the app.
import '../../styles/page.css';
import '../../styles/side.css';
import '../../styles/stage.css';
import '../../styles/sheet.css';
import '../../styles/first.css';

import type { CSSProperties, ReactNode } from 'react';

import { Name } from '../../Brand';
import { layoutOf } from '../../geometry';
import { Tip } from '../../Tip';
import { Toaster } from '../Toaster';
import { Skips } from '../Skips';
import { useViewport } from '../viewport';

/** While somebody types, a question and its field need this much more room than the text box alone. */
const FIELD_ROOM = 96;

export function Alone({ board, under, foot, children }: {
  readonly board: (size: number) => ReactNode;
  /** One line under the board. */
  readonly under: ReactNode;
  /** The text box, where there is somebody to talk to. */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}) {
  const { width, height, above } = useViewport();
  const layout = layoutOf(width, height, { typing: above ? above.height - FIELD_ROOM : null, first: true });
  const typing = layout.kind === 'phone' ? above : null;
  const phone = layout.kind === 'phone' || layout.kind === 'side';
  const sizes = {
    '--b': `${layout.board}px`,
    '--sheet-width': `${layout.sheet}px`,
    ...(typing ? { height: typing.height, top: typing.top } : {}),
  } as CSSProperties;
  return (
    <div className="cc app first" data-typing={typing ? '' : undefined} style={sizes}>
      {foot ? <Skips /> : null}
      <header className={phone ? 'phonebar' : 'brand'}>
        <Name />
      </header>
      <main className="stage" id="board" aria-label="Board">
        <div className="boards" />
        <div className="above" />
        <div className="play">
          <i className="eval none" />
          {board(layout.board)}
        </div>
        <p className="under-it" role="status">{under}</p>
      </main>
      <section className="sheet" aria-label="Coach">
        <div className="middle">
          <div className="scroll" tabIndex={-1}>{children}</div>
        </div>
        <Toaster />
        {foot}
      </section>
      <Tip />
    </div>
  );
}
