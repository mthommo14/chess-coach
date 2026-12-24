import { useEffect, useState } from 'react';

const SHOWN_MS = 4000;

/** Why the last piece did not go where it was put. It goes away by itself, and with the position. */
export function useRefusal(fen: string): readonly [string | null, (says: string) => void] {
  const [refusal, setRefusal] = useState<{ readonly fen: string; readonly says: string } | null>(null);
  useEffect(() => {
    if (!refusal) return undefined;
    const timer = setTimeout(() => setRefusal(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [refusal]);
  return [refusal?.fen === fen ? refusal.says : null, (says) => setRefusal({ fen, says })];
}
