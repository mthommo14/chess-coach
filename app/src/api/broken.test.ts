/** What the server is told of an error in the browser: where it was, and nothing of what it says. */
import '../../dev/fake-page';

import { keepError, keepWhatBreaks } from './broken';

const SCRIPT = 'https://chess.example/_expo/static/js/web/index-0a1b2c.js';
const PRIVATE = '8/8/8/8 of alex@example.com';
const broke = (at: string, name = 'TypeError') => Object.assign(new TypeError(PRIVATE), { name, stack: `TypeError: ${PRIVATE}\n    at f (${SCRIPT}:${at})\n    at https://other.example/x.js:1:2` });

const sent: { readonly kind: string; readonly page: string; readonly at: readonly string[] }[] = [];
const answer = jest.fn();
const root = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }));
keepWhatBreaks();

beforeEach(() => {
  sent.length = 0;
  answer.mockReset().mockResolvedValue({ json: async () => ({ code: '7KQ2MX' }) });
  globalThis.fetch = jest.fn((_: string, { body }: { readonly body: string }) => {
    sent.push(JSON.parse(body));
    return answer();
  }) as unknown as typeof fetch;
});

test('it says where, on which page, and not what was open there or what the error said', async () => {
  window.history.replaceState(null, '', '/games/143211223344');
  expect(await keepError(broke('1:10'))).toBe('7KQ2MX');
  expect(sent).toEqual([{ kind: 'TypeError', page: 'games', build: null, at: ['index-0a1b2c.js:1:10'] }]);
});

test('the same one again is not sent again, and has the same code', async () => {
  const codes = await Promise.all([keepError(broke('1:20')), keepError(broke('1:20'))]);
  expect([codes, sent.length]).toEqual([['7KQ2MX', '7KQ2MX'], 1]);
});

test.each([
  ['cannot be reached', '2:1', () => answer.mockRejectedValue(new TypeError('Failed to fetch'))],
  ['is being replaced', '2:2', () => answer.mockResolvedValue({ status: 503, json: async () => ({ error: { code: 'unavailable' } }) })],
  ['answers with something else', '2:3', () => answer.mockResolvedValue({ json: async () => JSON.parse('<html>') })],
])('when the server %s there is no code, and the same one is sent again the next time', async (_, at, fails) => {
  const error = broke(at);
  fails();
  expect(await keepError(error)).toBeNull();
  answer.mockResolvedValue({ json: async () => ({ code: '7KQ2MX' }) });
  expect([await keepError(error), sent.length]).toEqual(['7KQ2MX', 2]);
});

test('when the server keeps no more that day there is no code, and the same one is not sent again', async () => {
  answer.mockResolvedValue({ json: async () => ({ code: null }) });
  expect([await keepError(broke('2:4')), await keepError(broke('2:4')), sent.length]).toEqual([null, null, 1]);
});

test('what breaks after a press is told, and what the server refused, was given up or came from elsewhere is not', () => {
  const thrown = (error: unknown, filename = SCRIPT) => window.dispatchEvent(new window.ErrorEvent('error', { error, filename, lineno: 9, colno: 8 }));
  const rejected = (reason: unknown) => window.dispatchEvent(Object.assign(new window.Event('unhandledrejection'), { reason }));
  thrown(broke('3:1')); // the early script of the page tells what breaks before the app stands
  expect(sent).toEqual([]);
  root.append('The app');
  root.append(document.createElement('main'));
  thrown(broke('3:2'));
  thrown('only words');
  rejected(broke('3:3'));
  rejected(broke('3:4', 'ApiError'));
  rejected(broke('3:5', 'AbortError'));
  thrown(new TypeError(PRIVATE), 'chrome-extension://abc/x.js');
  expect(sent.map(({ at }) => at)).toEqual([['index-0a1b2c.js:3:2'], ['index-0a1b2c.js:9:8'], ['index-0a1b2c.js:3:3']]);
  expect(JSON.stringify(sent)).not.toContain('alex');
});
