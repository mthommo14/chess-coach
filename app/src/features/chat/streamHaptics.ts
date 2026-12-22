// T3's streaming haptic rule (threadStreamHaptics.ts): a new reply ticks once, then growth
// ticks at most once per 320ms, so a fast stream reads as texture rather than a buzz.
// T3 ships it off by default behind a setting. This app has no settings screen, so it stays
// off by default here too; flip STREAM_HAPTICS_ENABLED to feel it.
export const STREAM_HAPTICS_ENABLED = false;

const STREAM_HAPTIC_THROTTLE_MS = 320;

export interface StreamingMark {
  readonly id: string;
  readonly textLength: number;
}

export function shouldTickStreamHaptic(input: {
  readonly enabled: boolean;
  readonly previous: StreamingMark | null;
  readonly latest: StreamingMark | null;
  readonly lastTickAt: number;
  readonly now: number;
}): boolean {
  if (!input.enabled) return false;
  const { previous, latest } = input;
  if (latest === null) return false;
  if (previous?.id !== latest.id) return true;
  if (latest.textLength <= previous.textLength) return false;
  return input.now - input.lastTickAt >= STREAM_HAPTIC_THROTTLE_MS;
}
