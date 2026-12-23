import type { ReactNode } from 'react';

/** Only a browser can be looking at the hosted copy, so on the phone the app opens as it is; see SignInGate.web.tsx. */
export function SignInGate({ children }: { readonly children: ReactNode }) {
  return children;
}

export function signOut(): Promise<void> {
  return Promise.resolve();
}
