/** Used by tests alone; its types come in a package the app does not otherwise need. */
declare module 'react-dom/server' {
  import type { ReactNode } from 'react';

  export function renderToStaticMarkup(node: ReactNode): string;
}
