import AsyncStorage from '@react-native-async-storage/async-storage';

import { keyFor } from '@/api/player';

/** Reads a JSON value of the chosen player's, or null when it is missing or unreadable. */
export async function readJson<T>(key: string): Promise<T | null> {
  try {
    const text = await AsyncStorage.getItem(keyFor(key));
    return text === null ? null : (JSON.parse(text) as T);
  } catch {
    return null;
  }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(keyFor(key), JSON.stringify(value));
  } catch {
    // Storage full or unavailable: the app keeps working, it just will not remember this.
  }
}
