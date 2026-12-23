// The backend lets in its own page and nobody else's, and goes by these headers behind the dev server.
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { createApiProxy } from './api-proxy';

const listen = (server: http.Server) =>
  new Promise<number>((done) => server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port)));

it('says which address the page was opened at, beside its own', async () => {
  let got: http.IncomingHttpHeaders = {};
  const backend = http.createServer((req, res) => {
    got = req.headers;
    res.setHeader('X-Chess-Build', 'abc').end('{}');
  });
  const target = await listen(backend);
  const proxy = createApiProxy({ target: `http://127.0.0.1:${target}` });
  const front = http.createServer((req, res) => proxy(req, res, () => res.end()));
  const port = await listen(front);
  const headers = { host: '192.168.1.5:8081', origin: 'http://192.168.1.5:8081' };
  const answer = await new Promise<http.IncomingMessage>((done) =>
    http.get({ host: '127.0.0.1', port, path: '/api/health', headers, agent: false }, done),
  );
  answer.resume();
  expect(got).toMatchObject({
    host: `127.0.0.1:${target}`,
    origin: 'http://192.168.1.5:8081',
    'x-forwarded-host': '192.168.1.5:8081',
  });
  expect(answer.headers['x-chess-build']).toBe('abc');
  front.close();
  backend.close();
});
