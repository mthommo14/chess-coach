// Style sheets of the workspace in the page of the tests (fake-page.ts), for a test of what they leave on show. jsdom knows
// no rule within a rule, so they go through the parser that builds them for an older browser.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

interface Lightning {
  readonly transform: (sheet: { readonly filename: string; readonly code: Uint8Array; readonly targets: { readonly safari: number } }) => { readonly code: Uint8Array };
}
// It comes with Expo, so Expo is asked where it is.
const { transform } = createRequire(createRequire(require.resolve('expo/metro-config')).resolve('@expo/metro-config'))('lightningcss') as Lightning;
const SAFARI_14 = 14 << 16;

/** Puts these sheets on the page. What comes back takes them away again. */
export function wear(...names: readonly string[]): () => void {
  const style = document.head.appendChild(document.createElement('style'));
  style.textContent = names
    .map((filename) => transform({ filename, code: readFileSync(join(__dirname, '../src/features/desktop/styles', filename)), targets: { safari: SAFARI_14 } }).code)
    .map((code) => Buffer.from(code).toString())
    .join('\n');
  return () => style.remove();
}

/** Whether the sheets leave it on the page: neither it nor anything around it is taken out. */
export function isShown(one: Element | null): boolean {
  for (let at = one; at; at = at.parentElement) if (getComputedStyle(at).display === 'none') return false;
  return one?.isConnected ?? false;
}
