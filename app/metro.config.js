// Learn more: https://docs.expo.dev/guides/customizing-metro/
const { getDefaultConfig } = require('expo/metro-config');

const { createApiProxy } = require('./dev/api-proxy');

const config = getDefaultConfig(__dirname);

// Mount the /api proxy on the dev server. Expo's CLI runs this enhancer when it builds
// its middleware stack, ahead of the web history fallback, so /api never gets index.html.
const apiProxy = createApiProxy();
const previousEnhancer = config.server?.enhanceMiddleware;
config.server = {
  ...config.server,
  enhanceMiddleware: (middleware, server) => {
    const inner = previousEnhancer ? previousEnhancer(middleware, server) : middleware;
    return (req, res, next) => apiProxy(req, res, () => inner(req, res, next));
  },
};

module.exports = config;
