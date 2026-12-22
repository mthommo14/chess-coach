// One slot shows either Send or the running-turn action (T3's composerSendPresentation.ts).
// T3 can queue or steer a running turn; the Chess Coach API answers a second message with
// 409, so while a turn runs the slot is always Stop.
export interface ComposerSendPresentation {
  readonly action: 'send' | 'stop';
  readonly label: string;
  readonly icon: 'arrowUp' | 'stop';
  readonly disabled: boolean;
}

export function resolveComposerSendPresentation(input: {
  readonly running: boolean;
  readonly stopping: boolean;
  readonly hasContent: boolean;
}): ComposerSendPresentation {
  if (input.running || input.stopping) {
    return { action: 'stop', label: input.stopping ? 'Stopping' : 'Stop the coach', icon: 'stop', disabled: input.stopping };
  }
  return { action: 'send', label: 'Send', icon: 'arrowUp', disabled: !input.hasContent };
}
