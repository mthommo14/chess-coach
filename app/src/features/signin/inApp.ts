// Which app a page is open inside of. A link in a chat opens in a browser of that app's own, with cookies of its own, so
// whoever signs in there is signed in only there, and that is worth saying before they do.

/** What each of them writes into the name of its browser. Messenger's also has what Facebook's has, so it comes first. */
const APPS: readonly (readonly [name: string, mark: RegExp])[] = [
  ['Messenger', /MessengerForiOS|MessengerLiteForiOS|FB_IAB\/MESSENGER|Orca-Android/],
  ['Instagram', /Instagram/],
  ['Facebook', /FBAN|FBAV|FB_IAB/],
  ['Snapchat', /Snapchat/],
  ['TikTok', /musical_ly|BytedanceWebview|TikTok/],
  ['WeChat', /MicroMessenger/],
  ['LINE', /\bLine\//],
  ['LinkedIn', /LinkedInApp/],
  ['X', /Twitter for (iPhone|iPad)|TwitterAndroid/],
];

export const appIn = (agent: string): string | null => APPS.find(([, mark]) => mark.test(agent))?.[0] ?? null;
export const appHere = (): string | null => appIn(globalThis.navigator?.userAgent ?? '');
