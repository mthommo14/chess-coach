// Looking something up in the encyclopedia while it is typed. The server understands everyday words, misspellings and
// moves. What was found stays until the next answer is here, so the list does not jump with each letter.
import { useEffect, useEffectEvent, useState } from 'react';

import { api } from '@/api/client';
import { onServerBack } from '@/api/server';
import type { EncyclopediaFound } from '@/api/types';

import { latest, type Answer } from '../../shell/latest';

export interface Finding {
  readonly words: string;
  /** What was found, with the words it belongs to. */
  readonly answer: Answer<EncyclopediaFound> | null;
}

export const NOTHING: Finding = { words: '', answer: null };

export function useFinding(first: Finding = NOTHING) {
  const [words, setWords] = useState(first.words);
  const [answer, setAnswer] = useState(first.answer);
  const [failed, setFailed] = useState(false);
  const [asking] = useState(() =>
    latest(
      (typed, signal) => {
        setFailed(false);
        return api.searchEncyclopedia(typed, signal).catch((error: unknown) => {
          if (!signal.aborted) setFailed(true);
          throw error;
        });
      },
      setAnswer,
    ),
  );
  useEffect(() => {
    // The page can begin with words that were typed somewhere else, or that nobody has asked the server about yet.
    if (first.answer?.words !== first.words.trim()) asking.type(first.words);
    return asking.stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asking]);
  const type = (typed: string) => {
    setWords(typed);
    asking.type(typed);
  };
  /** Asks about the same words once more. */
  const again = () => {
    asking.type('');
    asking.type(words);
  };
  const back = useEffectEvent(again);
  useEffect(() => (failed ? onServerBack(back) : undefined), [failed]);
  return { words, answer, failed, type, again };
}
