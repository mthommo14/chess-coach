// The browser begins here: one workspace at every address, without the phone app's router and packages. The build
// holds it to that (dev/check-script.js). The styles come first, so that their order is the one that `styles/index.ts` states.
import '@/features/desktop/styles';

import { createRoot } from 'react-dom/client';

import { keepWhatBreaks } from '@/api/broken';
import { whenPainted } from '@/features/desktop/early/painted';
import { ErrorBoundary } from '@/features/desktop/shell/ErrorBoundary';
import { Workspace } from '@/features/desktop/shell/Workspace';
import { SignInGate } from '@/features/signin/SignInGate';

keepWhatBreaks();
whenPainted(() =>
  createRoot(document.getElementById('root')!).render(
    <ErrorBoundary root>
      <SignInGate>
        <Workspace />
      </SignInGate>
    </ErrorBoundary>,
  ),
);
