import { Component, type ReactNode } from 'react';

import { workspace } from '../store/workspace';
import { Btn } from '../ui';

interface Props {
  readonly children: ReactNode;
  /** Around everything: then what was kept can be the cause, so there is a way to start without it. */
  readonly root?: boolean;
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
      <div className={`broken${root ? ' broken-root' : ''}`} role="alert">
        <h2>{root ? 'ChessBrain stopped' : 'This part stopped'}</h2>
        <p>{root ? 'If it happens again, start fresh. Games, puzzles and lessons are kept; open boards and chats are not.' : 'The rest still works.'}</p>
        <div className="actions">
          <Btn look="primary" icon="rotate-ccw" onClick={() => this.setState({ failed: false })}>
            Retry
          </Btn>
          {root ? <Btn onClick={() => workspace.startFresh()}>Start fresh</Btn> : null}
        </div>
      </div>
    );
  }
}
