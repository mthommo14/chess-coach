import { useSyncExternalStore } from 'react';

import { onTimeZone, timesNow, type Times } from './time';

/**
 * The clock for a part of the page that draws a time. The server may say whose clock to show after the page is there,
 * and then this gives another one, so that the time is drawn again and nothing else starts anew.
 */
export const useTimes = (): Times => useSyncExternalStore(onTimeZone, timesNow, timesNow);
