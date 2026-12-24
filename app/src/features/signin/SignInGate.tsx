import { useEffect, useState, type ReactNode } from 'react';

import { learnTimeZone } from './zone';

/**
 * Only a browser can be looking at the hosted copy, so the phone needs no way in; see SignInGate.web.tsx. It asks the
 * server whose clock to show before anything is drawn, and opens as it is when the server does not answer soon. What
 * is open stays as it is when the zone comes after that: whatever draws a time reads the clock itself (`useTimes`).
 */
export function SignInGate({ children }: { readonly children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => learnTimeZone(() => setOpen(true)), []);
  return open ? children : null;
}

export function signOut(_meant = false): Promise<readonly string[]> {
  return Promise.resolve([]);
}
