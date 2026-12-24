import { Redirect } from 'expo-router';

/** The address of an invite link. `SignInGate` shows its page before anything here, so whoever gets this far is in. */
export default function JoinScreen() {
  return <Redirect href="/" />;
}
