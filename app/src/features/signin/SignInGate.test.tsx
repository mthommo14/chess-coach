/** The phone's way in: it opens on the clock it has, and stays as it is when the server says another one after that. */
import { act, useEffect, useState } from 'react';

import { draw, write, type Drawn } from '../../../dev/fake-page';

import { api } from '@/api/client';
import type { Health, Player } from '@/api/types';
import { setTimeZone } from '@/lib/time';
import { useTimes } from '@/lib/useTimes';

import { SignInGate } from './SignInGate';
import { OPEN_MS } from './zone';

const NINE_IN_LONDON = '2026-12-01T09:00:00Z';
const london: Player = { id: 'main', site: 'chess.com', username: 'example_player', name: 'Alex', time_zone: 'Europe/London', time_class: 'rapid', since: null, games_asked: null, added_here: false };
const health = { ok: true, hosted: false, signed_in: true, claude: 'ready', players: [london] } as unknown as Health;

let begun = 0;
/** What is under the gate: something that is only here (a draft), and a time. */
function Opened() {
  const times = useTimes();
  const [draft, setDraft] = useState('');
  useEffect(() => {
    begun += 1;
  }, []);
  return (
    <>
      <input aria-label="Draft" value={draft} onChange={(event) => setDraft(event.target.value)} />
      <time>{`${times.formatTime(NINE_IN_LONDON)}, ${times.zoneLabel}`}</time>
    </>
  );
}

let page: Drawn;
beforeEach(() => {
  jest.useFakeTimers();
  setTimeZone('Australia/Perth');
  begun = 0;
});
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

test('what is open stays as it is when the zone comes after it has opened, and its times are drawn again', async () => {
  let answers!: (health: Health) => void;
  jest.spyOn(api, 'health').mockReturnValue(new Promise<Health>((resolve) => (answers = resolve)));
  page = draw(
    <SignInGate>
      <Opened />
    </SignInGate>,
  );
  expect(page.box.querySelector('time')).toBeNull();
  await act(() => jest.advanceTimersByTimeAsync(OPEN_MS));
  expect(page.box.querySelector('time')!.textContent).toBe('5:00 pm, Perth time');
  write(page.box.querySelector('input')!, 'half a question');

  await act(async () => {
    answers(health);
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(page.box.querySelector('time')!.textContent).toBe('9:00 am, London time');
  expect(page.box.querySelector('input')!.value).toBe('half a question');
  expect(begun).toBe(1);
});
