import { Component, type ReactNode } from 'react';

import { codeWords, keepError } from '@/api/broken';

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

interface State {
  readonly failed: boolean;
  /** By which the error can be found, once the server has kept it. */
  readonly code: string | null;
}

/** Keeps a part that cannot be drawn from taking the rest with it. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false, code: null };
  private last: unknown;

  static getDerivedStateFromError() {
    return { failed: true, code: null };
  }

  override componentDidCatch(error: unknown) {
    this.last = error;
    void keepError(error).then((code) => {
      if (this.last === error) this.setState({ code });
    });
    // The picture of the last visit (early/draw.ts) lies over the app, and over this too. It sees that something stands under
    // it once this script is done, and only then can it be asked to give way.
    if (this.props.root) queueMicrotask(() => window.firstScreen?.give());
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    const { code } = this.state;
    // It has its place from the start, so that nothing moves when it comes.
    const report = <p className="report">{code && codeWords(code)}</p>;
    const again = <Btn look="ink" onClick={() => this.setState({ failed: false })}>Load it again</Btn>;
    if (!this.props.root) {
      return (
        <div className="broken" role="alert">
          <h2>This part stopped working. The rest is fine.</h2>
          <div className="acts">{again}</div>
          {report}
        </div>
      );
    }
    // Nothing else is there, not even the table.
    return (
      <div className="cc no-app">
        <div className="broken" role="alert">
          <h1>ChessBrain stopped working.</h1>
          <p>If it happens again, start fresh. Your games, puzzles and lessons are kept. The boards that are open are not.</p>
          <div className="acts">
            {again}
            <Btn onClick={startFresh}>Start fresh</Btn>
          </div>
          {report}
        </div>
      </div>
    );
  }
}
