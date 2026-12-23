// What the screen showing can do from the keyboard. The same list fills the search box, so nothing is a secret.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

import type { IconName } from './icons';

export interface Command {
  readonly name: string;
  readonly icon: IconName;
  /** As it is written on a key: "F", "Space", "←", "Ctrl K". Without one it is only in the search box. */
  readonly key?: string;
  readonly run: () => void;
  /** Nothing to do just now. */
  readonly off?: boolean;
}

const screens = new Set<RefObject<readonly Command[]>>();

/** Offers these while the component is on screen and `on`. */
export function useCommands(commands: readonly Command[], on = true) {
  const latest = useRef(commands);
  useLayoutEffect(() => {
    latest.current = commands;
  });
  useEffect(() => {
    if (!on) return undefined;
    screens.add(latest);
    return () => {
      screens.delete(latest);
    };
  }, [on]);
}

export const commandsNow = () => [...screens].flatMap((screen) => screen.current).filter((command) => !command.off);

/** Keys that move about say nothing in a list of things to do. */
const MOVES: ReadonlySet<string> = new Set(['←', '→', 'Home', 'End', 'Esc']);
export const isListed = (command: Command) => !MOVES.has(command.key ?? '');

const WRITTEN: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ' ': 'Space', Escape: 'Esc' };

/** The key that was pressed, as a command writes it. */
export function keyName(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey'>): string {
  const key = WRITTEN[event.key] ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key);
  return event.ctrlKey || event.metaKey ? `Ctrl ${key}` : key;
}

/** Runs the command of a key, unless the key belongs to a field, a menu or a focused button. */
export function useCommandKeys() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      const held = event.ctrlKey || event.metaKey;
      if (target?.closest('dialog, [popover]') || (!held && target?.closest('input, textarea, select'))) return;
      const key = keyName(event);
      if (key === 'Space' && target?.closest('button, a, summary, [role=button]')) return;
      const command = commandsNow().find((one) => one.key === key);
      if (!command) return;
      event.preventDefault();
      command.run();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}
