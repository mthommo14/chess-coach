import { Workspace } from '@/features/desktop/shell/Workspace';
import { SignInGate } from '@/features/signin/SignInGate';

/** In a browser there is one workspace, whatever the width and the address. The screens beside this file are the phone app's. */
export default function WebLayout() {
  return (
    <SignInGate>
      <Workspace />
    </SignInGate>
  );
}
