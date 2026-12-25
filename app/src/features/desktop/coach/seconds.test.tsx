import { doing, draw } from '../../../../dev/fake-page';
import { useSeconds } from './seconds';

const NOW = Date.parse('2026-12-24T10:00:00Z');
const at = (seconds: number) => new Date(NOW + seconds * 1000).toISOString();

function Shown({ since }: { readonly since: string | null }) {
  return useSeconds(since);
}

beforeEach(() => jest.useFakeTimers({ now: NOW }));
afterEach(() => jest.useRealTimers());

test('the seconds go on while something lasts, and nothing ticks after it', () => {
  const { box, again, end } = draw(<Shown since={at(-3)} />);
  expect(box.textContent).toBe('3');
  doing(() => jest.advanceTimersByTime(2000));
  expect(box.textContent).toBe('5');

  again(<Shown since={null} />);
  expect([box.textContent, jest.getTimerCount()]).toEqual(['0', 0]);
  again(<Shown since={at(0)} />);
  expect(jest.getTimerCount()).toBe(1);
  end();
  expect(jest.getTimerCount()).toBe(0);
});

test('a server whose clock is ahead does not count backwards', () => {
  const { box, end } = draw(<Shown since={at(20)} />);
  expect(box.textContent).toBe('0');
  end();
});
