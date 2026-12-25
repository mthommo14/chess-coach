// The types of react-dom come in a package the app does not otherwise need.

declare module 'react-dom' {
  import type { ReactNode } from 'react';

  /** Draws `children` into another place of the page. */
  export function createPortal(children: ReactNode, place: Element): ReactNode;
  /** Draws what `change` sets before it returns, for a view transition that has to see the page as it will be. */
  export function flushSync<T>(change: () => T): T;
}

declare module 'react-dom/client' {
  import type { ReactNode } from 'react';

  export interface Root {
    readonly render: (node: ReactNode) => void;
    readonly unmount: () => void;
  }
  export function createRoot(box: Element): Root;
}

/** Used by tests alone. */
declare module 'react-dom/server' {
  import type { ReactNode } from 'react';

  export function renderToStaticMarkup(node: ReactNode): string;
}
