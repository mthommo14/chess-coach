// The first words of the coach for somebody who hears the page. The talk reads out what comes after it was opened, and
// these come together with it, just when the focus goes to the board or to the text box.
import { useSyncExternalStore } from 'react';

import type { AssistantItem } from '@/features/chat/chatReducer';

import { spokenAnswer, spokenChoices } from '../../coach/spoken';
import type { Thread } from '../../store/model';

/** After the name of what has the focus, which would talk over them. */
const AFTER_MS = 400;
/** Then they are not in the page a second time. */
const GONE_MS = 15_000;

let words = '';
const listeners = new Set<() => void>();
function put(next: string) {
  words = next;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** What the coach has said, and the answers there are. Nothing where the board is all there is. */
export function firstWords({ chat, choices }: Pick<Thread, 'chat' | 'choices'>): string {
  const item = chat.items.findLast((one): one is AssistantItem => one.kind === 'assistant');
  return [item ? spokenAnswer(item) : '', choices ? spokenChoices(choices) : ''].filter(Boolean).join(' ');
}

export function sayFirstWords(thread: Thread) {
  const first = firstWords(thread);
  if (first === '') return;
  setTimeout(() => put(first), AFTER_MS);
  setTimeout(() => put(''), GONE_MS);
}

export const useFirstWords = (): string => useSyncExternalStore(subscribe, () => words, () => '');
