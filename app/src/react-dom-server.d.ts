// The types of react-dom come in a package the app does not otherwise need.

declare module 'react-dom' {
  /** Draws what `change` sets before it returns, for a view transition that has to see the page as it will be. */
  export function flushSync<T>(change: () => T): T;
}

/** Used by tests alone. */
declare module 'react-dom/server' {
  import type { ReactNode } from 'react';

  export function renderToStaticMarkup(node: ReactNode): string;
}
