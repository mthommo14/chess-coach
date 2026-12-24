import { Component, type ReactNode } from 'react';

import { forgetAnswers } from '../answers';
import { workspace } from '../store/workspace';
import { Btn } from '../ui';

interface Props {
  readonly children: ReactNode;
  /** Around everything: then what was kept can be the cause, so there is a way to start without it. */
  readonly root?: boolean;
}

/** Without anything that this browser kept: the boards, and the answers of the last visit. */
function startFresh() {
  forgetAnswers();
  workspace.startFresh();
}

/** Keeps a part that cannot be drawn from taking the rest with it. */
export class ErrorBoundary extends Component<Props, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    const { root = false } = this.props;
    return (
      <div className="broken" role="alert">
        <h2>{root ? 'ChessBrain stopped working.' : 'This part stopped working. The rest is fine.'}</h2>
        {root ? <p>If it happens again, start fresh. Your games, puzzles and lessons are kept. The boards that are open are not.</p> : null}
        <div className="acts">
          <Btn look="ink" onClick={() => this.setState({ failed: false })}>
            Load it again
          </Btn>
          {root ? <Btn onClick={startFresh}>Start fresh</Btn> : null}
        </div>
      </div>
    );
  }
}
