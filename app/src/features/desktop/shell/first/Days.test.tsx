import { doing, draw, write, type Drawn } from '../../../../../dev/fake-page';

import { Days, useDays } from './Days';

let shown: ReturnType<typeof useDays>;
let page: Drawn;

function Asked({ before }: { readonly before: string }) {
  const days = useDays('Australia/Perth', before);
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

test('the last year is chosen, and a day of their own begins with the day that was chosen until then', () => {
  page = draw(<Asked before="2026-12-01" />);
  expect([shown.day, field()]).toEqual(['2025-12-27', null]);
  press('The last 3 months');
  press('From a day I choose');
  expect([shown.day, field()!.value, field()!.min, field()!.max]).toEqual(['2026-09-27', '2026-09-27', '2007-01-01', '2026-12-01']);
});

test('while the year is typed there is no day yet, and nothing is said to be wrong', () => {
  page = draw(<Asked before="2026-12-01" />);
  press('From a day I choose');
  const seen = ['0002-09-27', '0020-09-27', '0202-09-27', '2024-09-27'].map((typed) => {
    write(field()!, typed);
    return [shown.day, field()!.getAttribute('aria-invalid')];
  });
  expect(seen).toEqual([[null, null], [null, null], [null, null], ['2024-09-27', null]]);
});

test('where every choice is here already, a day a year earlier stands there to begin with', () => {
  page = draw(<Asked before="2024-05-01" />);
  expect([shown.day, field()!.value, field()!.max]).toEqual(['2023-05-01', '2023-05-01', '2024-05-01']);
});

test('and it is never earlier than the sites', () => {
  page = draw(<Asked before="2007-06-01" />);
  expect([shown.day, field()!.value]).toEqual(['2007-01-01', '2007-01-01']);
});
