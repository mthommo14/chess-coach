// Finding an account by its name, one step at a time: in the window that asks for it, and on the page about the player.
import { useEffect, useRef, useState, type RefObject } from 'react';

import { api } from '@/api/client';
import { choosePlayer } from '@/api/player';
import { choiceOf } from '@/features/players/usePlayers';

import { useFocusBack } from './focusBack';
import { failureOf, found, linkTrouble, nameTrouble, NO_LINK, otherSite, staying, type Link, type Remedy } from './link';
import { tries } from './tries';

/** How often our own server is asked for while it is away. */
const AGAIN_MS = 5000;

/** Tries again by itself while our own server is away. */
export function useWhileAway(waits: boolean, again: () => unknown) {
  useEffect(() => {
    if (!waits) return undefined;
    const timer = setInterval(() => void api.health().then(again, () => undefined), AGAIN_MS);
    return () => clearInterval(timer);
  }, [waits, again]);
}

export interface Linking {
  readonly link: Link;
  /** What was pressed and is being done. */
  readonly busy: string | null;
  readonly field: RefObject<HTMLInputElement | null>;
  /** Something else was typed or chosen. Nothing happens while something is done that cannot be taken back. */
  readonly turn: (next: Link) => void;
  readonly lookUp: (from: Link) => void;
  /** Links the account. What stands in the way is then said under it. */
  readonly take: (work: () => Promise<void>) => void;
  readonly remedy: (what: Exclude<Remedy, 'without'>) => void;
}

/** `here` is for somebody who is here already, for whom there is nothing to start without an account. */
export function useLink(start: Link = NO_LINK, here = false): Linking {
  const [link, setLink] = useState(start);
  const [busy, setBusy] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const press = useFocusBack(link.trouble, field);
  const [tried] = useState(() =>
    tries<Link | void>({
      busy: setBusy,
      done: (next) => {
        if (next) setLink(next);
      },
      failed: (error) =>
        setLink((now) => {
          const trouble = linkTrouble(now, failureOf(error));
          return { ...now, trouble: here ? staying(trouble, now.site) : trouble };
        }),
    }),
  );
  useWhileAway(link.trouble?.waits ?? false, tried.again);

  const go = (what: string, work: () => Promise<Link | void>, waited = false) => {
    if (!tried.go(what, work, { waited })) return;
    press();
    setLink((now) => ({ ...now, trouble: null }));
  };
  const lookUp = (from: Link) => {
    const username = from.username.trim();
    if (username === '') return field.current?.focus();
    const asked: Link = { ...from, username, account: null, trouble: null };
    const trouble = nameTrouble(asked);
    if (trouble) field.current?.focus();
    else go('look', async () => found(asked, await api.lookUp(asked.site, asked.username)));
    setLink({ ...asked, trouble });
  };
  return {
    link,
    busy,
    field,
    turn: (next) => {
      if (tried.drop()) setLink(next);
    },
    lookUp,
    take: (work) => go('take', work, true),
    remedy: (what) => {
      if (what === 'other_site') lookUp({ ...link, site: otherSite(link.site) });
      else if (what === 'open') choosePlayer(choiceOf(link.trouble!.player!));
      else if (tried.again()) press();
    },
  };
}
