import { doing, draw, type Drawn } from '../../../../../dev/fake-page';

import { Days, useDays } from './Days';

let shown: ReturnType<typeof useDays>;
let page: Drawn;

function Asked({ before }: { readonly before?: string }) {
  const days = useDays('Australia/Perth', before ?? null);
  // eslint-disable-next-line react-hooks/globals -- only for what the test looks at
  shown = days;
  return <Days days={days} missing={false} />;
}
const press = (words: string) => doing(() => [...page.box.querySelectorAll('button')].find((button) => button.textContent!.startsWith(words))!.click());
const field = () => page.box.querySelector('input');

beforeEach(() => jest.useFakeTimers({ now: Date.parse('2026-12-27T04:00:00Z') }));
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

test('three months are chosen, and a day of their own begins with the day that was chosen until then', () => {
  page = draw(<Asked />);
  expect([shown.day, field()]).toEqual(['2026-09-27', null]);
  press('The last 12 months');
  press('From a day I choose');
  expect([shown.day, field()!.value, field()!.max]).toEqual(['2025-12-27', '2025-12-27', '2026-12-27']);
});

test('where every choice is here already, a day a year earlier stands there to begin with', () => {
  page = draw(<Asked before="2024-05-01" />);
  expect([shown.day, field()!.value, field()!.max]).toEqual(['2023-05-01', '2023-05-01', '2024-05-01']);
});
