import { Fragment, useEffect, useState, type ReactNode } from 'react';

import { timeZone } from '@/lib/time';

import { learnTimeZone } from './zone';

/**
 * Only a browser can be looking at the hosted copy, so the phone needs no way in; see SignInGate.web.tsx. It asks the
 * server whose clock to show before anything is drawn, and opens as it is when the server does not answer soon.
 */
export function SignInGate({ children }: { readonly children: ReactNode }) {
  const [zone, setZone] = useState<string | null>(null);
  useEffect(() => learnTimeZone(() => setZone(timeZone())), []);
  if (zone === null) return null;
  // Where the app opened before the server answered, times already drawn for another zone are drawn again.
  return <Fragment key={zone}>{children}</Fragment>;
}

export function signOut(): Promise<void> {
  return Promise.resolve();
}
