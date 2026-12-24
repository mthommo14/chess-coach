/** What a request tells about the server: that it is away, that it is back, that it is newer, and that it is only slow. */
import type * as ClientModule from './client';
import type * as ServerModule from './server';

const answer = (body: unknown, { status = 200, build = 'one' as string | null } = {}) =>
  ({ ok: status < 400, status, headers: { get: (name: string) => (name === 'X-Chess-Build' ? build : null) }, json: async () => body, text: async () => JSON.stringify(body) });

let api: typeof ClientModule.api;
let server: typeof ServerModule;
const request = jest.fn();
const before = globalThis.fetch;

beforeEach(() => {
  jest.useFakeTimers();
  request.mockReset();
  globalThis.fetch = request as unknown as typeof fetch;
  jest.isolateModules(() => {
    api = jest.requireActual<typeof ClientModule>('./client').api;
    server = jest.requireActual<typeof ServerModule>('./server');
  });
});
afterEach(() => {
  globalThis.fetch = before;
  jest.useRealTimers();
});

/** Never answers, and ends when it is told to stop, as a browser does. */
const silence = (_: unknown, { signal }: { signal: AbortSignal }) =>
  new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))));

test('a request that reaches nobody says that the server is away, and the next answer that it is back', async () => {
  const back = jest.fn();
  server.onServerBack(back);
  request.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(api.jobs()).rejects.toMatchObject({ code: 'unavailable' });
  expect(server.serverNow().away).toBe(true);
  expect(back).not.toHaveBeenCalled();
  request.mockResolvedValue(answer({ jobs: [] }));
  await api.jobs();
  await api.jobs();
  expect(server.serverNow().away).toBe(false);
  expect(back).toHaveBeenCalledTimes(1);
});

test('what stands in for a server that is away is not the server', async () => {
  request.mockResolvedValue(answer(null, { status: 502, build: null }));
  await expect(api.jobs()).rejects.toMatchObject({ code: 'unavailable' });
  expect(server.serverNow().away).toBe(true);
});

test('a server that cannot do one thing is there', async () => {
  request.mockResolvedValue(answer({ error: { code: 'unavailable', message: 'The coach is busy.' } }, { status: 503 }));
  await expect(api.jobs()).rejects.toMatchObject({ message: 'The coach is busy.' });
  expect(server.serverNow().away).toBe(false);
});

test('another build is a newer server, and stays one', async () => {
  for (const [build, newer] of [['one', false], [null, false], ['two', true], ['two', true]] as const) {
    request.mockResolvedValueOnce(answer({ jobs: [] }, { build }));
    await api.jobs();
    expect(server.serverNow().newer).toBe(newer);
  }
});

test('health says whether the coach can answer', async () => {
  request.mockResolvedValue(answer({ claude: 'unavailable' }));
  await api.health();
  expect(server.serverNow().coach).toBe('unavailable');
});

describe('a request that takes too long', () => {
  test('is given up, and the server is only slow when it still says that it is there', async () => {
    request.mockImplementationOnce(silence).mockResolvedValue(answer({ claude: 'ready' }));
    const asked = expect(api.progress()).rejects.toMatchObject({ code: 'unavailable', message: 'This is taking too long.' });
    await jest.advanceTimersByTimeAsync(31_000);
    await asked;
    expect(request.mock.calls.map(([url]) => String(url).split('/api')[1])).toEqual(['/progress', '/health']);
    expect(server.serverNow().away).toBe(false);
  });

  test('is a server that is away when it does not even say that', async () => {
    request.mockImplementation(silence);
    const asked = expect(api.progress()).rejects.toMatchObject({ code: 'unavailable' });
    await jest.advanceTimersByTimeAsync(40_000);
    await asked;
    expect(server.serverNow().away).toBe(true);
  });

  test('is not one that whoever asked has stopped', async () => {
    request.mockImplementation(silence);
    const stop = new AbortController();
    const asked = expect(api.searchEncyclopedia('fork', stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
    stop.abort();
    await asked;
    await jest.advanceTimersByTimeAsync(40_000);
    expect(request).toHaveBeenCalledTimes(1);
    expect(server.serverNow().away).toBe(false);
  });
});

test('an answer that is read back has the events that its stream had, without those that do not fit', async () => {
  const text = { event: 'text_delta', data: { text: 'Look.' } };
  request.mockResolvedValue(answer({ turns: [{ id: 1, events: [{ event: 'board', data: { id: 'b' } }, text, { event: 'of_tomorrow', data: {} }] }, { id: 2, events: [] }] }));
  await expect(api.chat('s')).resolves.toEqual([{ id: 1, events: [text] }, { id: 2, events: [] }]);
});
