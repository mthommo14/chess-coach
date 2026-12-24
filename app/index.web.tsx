// The browser begins here: one workspace at every address, without the phone app's router and packages. `web.test.ts` holds
// it to that. The styles come first, so that their order is the one that `styles/index.ts` states.
import '@/features/desktop/styles';

import { createRoot } from 'react-dom/client';

import { Workspace } from '@/features/desktop/shell/Workspace';
import { SignInGate } from '@/features/signin/SignInGate';

createRoot(document.getElementById('root')!).render(
  <SignInGate>
    <Workspace />
  </SignInGate>,
);
