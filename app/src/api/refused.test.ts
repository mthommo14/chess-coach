// What the server refuses is said in its own words, also when a question to the coach never begins.
import { api, streamChat } from './client';

const refusal = (status: number, error: object) =>
  ({ ok: false, status, headers: new Headers({ 'X-Chess-Build': 'one' }), text: async () => JSON.stringify({ error }) }) as unknown as Response;
let mockAnswer: Response;
jest.mock('./stream', () => ({ streamingFetch: async () => mockAnswer }));
const SAYS = 'This cannot be kept, because your 20 MB on this site are full.';

test('somebody who keeps as much as they can reads why their question is not answered', async () => {
  mockAnswer = refusal(413, { code: 'full', message: SAYS });
  await expect(streamChat({ session_id: null, message: 'Why?' }, () => undefined)).rejects.toMatchObject({ code: 'full', status: 413, message: SAYS });
});

test('what Stockfish does not do today comes with the time from which it does', async () => {
  globalThis.fetch = (async () => refusal(503, { code: 'unavailable', message: 'It rests.', retry_at: '2027-01-02T00:00:00Z' })) as typeof fetch;
  await expect(api.wrongMove('fen', 'e2e4', null)).rejects.toMatchObject({ message: 'It rests.', retryAt: '2027-01-02T00:00:00Z' });
});
