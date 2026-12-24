// Proxies every request under /api on the Expo dev server to the Chess Coach backend,
// so the phone (LAN or tunnel) and the web target use one origin for the bundle and the API.
// Responses are piped through unbuffered, so the chat's server-sent events stream intact.
const http = require('node:http');
const https = require('node:https');

const DEFAULT_TARGET = 'http://127.0.0.1:8000';

// Hop-by-hop headers belong to one connection and must not be forwarded (RFC 9110, 7.6.1).
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function forwardableHeaders(headers) {
  const out = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined && !HOP_BY_HOP.has(name.toLowerCase())) out[name] = value;
  }
  return out;
}

function isApiPath(url) {
  return url === '/api' || url.startsWith('/api/') || url.startsWith('/api?');
}

function createApiProxy(options = {}) {
  const target = new URL(options.target || process.env.CHESS_COACH_API_TARGET || DEFAULT_TARGET);
  const transport = target.protocol === 'https:' ? https : http;
  const basePath = target.pathname.replace(/\/$/, '');
  let announced = false;

  return function apiProxy(req, res, next) {
    const url = req.url || '';
    if (!isApiPath(url)) return next();
    if (!announced) {
      announced = true;
      console.log(`[api-proxy] /api -> ${target.origin}${basePath}`);
    }

    const headers = forwardableHeaders(req.headers);
    // The backend compares the page's address with the one that was asked for, so it is told both.
    headers['x-forwarded-host'] = headers.host;
    headers.host = target.host;
    // Ask for an uncompressed reply so nothing has to buffer it to decode.
    headers['accept-encoding'] = 'identity';

    const upstream = transport.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port,
        method: req.method,
        path: `${basePath}${url}`,
        headers,
      },
      (upstreamRes) => {
        const outHeaders = forwardableHeaders(upstreamRes.headers);
        const isStream = String(upstreamRes.headers['content-type'] || '').startsWith(
          'text/event-stream',
        );
        if (isStream) {
          outHeaders['cache-control'] = 'no-cache, no-transform';
          outHeaders['x-accel-buffering'] = 'no';
        }
        res.writeHead(upstreamRes.statusCode || 502, outHeaders);
        if (isStream) {
          res.flushHeaders();
          if (res.socket) res.socket.setNoDelay(true);
        }
        upstreamRes.pipe(res);
        upstreamRes.on('error', () => res.destroy());
      },
    );

    upstream.on('error', (error) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          error: {
            code: 'unavailable',
            // Shown on the phone, where the backend's local address means nothing.
            message: "Can't reach the coach. Check that your PC is on and ChessBrain is running, then try again.",
          },
        }),
      );
      console.warn(`[api-proxy] ${req.method} ${url} failed, is the backend running at ${target.origin}? ${error.message}`);
    });

    // If the phone or browser goes away mid-stream, drop the upstream request too.
    res.on('close', () => {
      if (!res.writableFinished) upstream.destroy();
    });

    req.pipe(upstream);
  };
}

module.exports = { createApiProxy, isApiPath, DEFAULT_TARGET };
