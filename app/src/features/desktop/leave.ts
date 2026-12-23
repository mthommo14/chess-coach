import { signOut } from '@/features/signin/SignInGate';

import { showToast } from './toast';

/** Signs out of the hosted copy, and says so when it could not: the session would still be open. */
export const leave = () => void signOut().catch(() => showToast('You are still signed in. Try again.', 'error'));
