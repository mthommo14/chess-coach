/** The desktop workspace is for a browser window only; see DesktopApp.web.tsx. */
export function DesktopApp(): null {
  return null;
}

export function useIsDesktop(): boolean {
  return false;
}

/** Only the desktop workspace lets the player pick; a phone follows its own setting. */
export function useChosenScheme(): 'light' | 'dark' | null {
  return null;
}
