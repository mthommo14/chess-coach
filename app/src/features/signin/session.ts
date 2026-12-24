// Until when this browser's session on the hosted copy holds by its own date. The session itself is a cookie that no
// script can read. With the date the app can open before the server has answered, and with nothing it waits.
// public/index.html reads the same name.
const KEY = 'chess-coach.session.v1';

/** What the server last said about it. Null when there is none. */
export function keepSession(ends: string | null) {
  try {
    if (ends === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, ends);
  } catch {
    // Without storage the page waits for the server, as on a first visit.
  }
}

export function sessionHolds(): boolean {
  try {
    return Date.parse(window.localStorage.getItem(KEY) ?? '') > Date.now();
  } catch {
    return false;
  }
}
