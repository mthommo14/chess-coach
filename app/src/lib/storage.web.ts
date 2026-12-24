// The browser's own storage, under the names that the phone app's package gives it, so nothing that was kept is lost.
import { keyFor } from '@/api/player';

/** Reads a JSON value of the chosen player's, or null when it is missing or unreadable. */
export async function readJson<T>(key: string): Promise<T | null> {
  try {
    return JSON.parse(window.localStorage.getItem(keyFor(key)) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  try {
    window.localStorage.setItem(keyFor(key), JSON.stringify(value));
  } catch {
    // Storage full or blocked: the app keeps working, it just will not remember this.
  }
}
