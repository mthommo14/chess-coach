import { Redirect } from 'expo-router';

/**
 * Every other address. In a browser it is a thread or a page of the library, which the workspace of `_layout.web.tsx`
 * reads by itself (`features/desktop/store/address.ts`); without this file the router would show an error of its own there.
 */
export default function AnyPlace() {
  return <Redirect href="/" />;
}
