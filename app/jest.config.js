// Two kinds of tests. What the phone app shares with nobody, and what both apps load, is tested in the world of React
// Native. The workspace and the tools for building need none of that, and for a small file of tests making that world took
// longer than the tests. They get what a browser gets: `early.web.ts` and not `early.ts`.
const { realpathSync } = require('node:fs');
const { dirname } = require('node:path');
const phone = require('jest-expo/jest-preset');

const app = realpathSync.native(dirname(require.resolve('./package.json'))).replaceAll('\\', '/').replace(/[$()*+.?[\]^{|}]/g, '\\$&');
const WEB = `${app}/(src/features/desktop|dev)/`;
const testMatch = ['**/*.test.ts?(x)'];
const SCRIPTS = '\\.[jt]sx?$';
const [babel, options] = phone.transform[SCRIPTS];

module.exports = {
  testTimeout: 30_000,
  maxWorkers: 4, // with more they wait for each other, and each takes up to half a gigabyte
  projects: [
    {
      displayName: 'web',
      testMatch,
      testPathIgnorePatterns: [`^(?!${WEB})`],
      testEnvironment: 'node',
      setupFiles: ['<rootDir>/jest.web.js'],
      haste: { defaultPlatform: 'web', platforms: ['web'] },
      moduleNameMapper: { '^@/assets/(.*)$': '<rootDir>/assets/$1', '^@/(.*)$': '<rootDir>/src/$1' },
      transform: { [SCRIPTS]: [babel, { ...options, caller: { ...options.caller, platform: 'web' } }] },
      // These two come as modules, which Jest cannot load as they are.
      transformIgnorePatterns: ['/node_modules/(?!(expo|marked)/)'],
    },
    {
      displayName: 'phone',
      preset: 'jest-expo',
      testMatch,
      testPathIgnorePatterns: ['/node_modules/', `^${WEB}`],
      setupFiles: ['<rootDir>/jest.setup.js'],
      transformIgnorePatterns: [
        '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|marked))',
        '/node_modules/react-native-reanimated/plugin/',
        '/node_modules/@react-native/babel-preset/',
      ],
    },
  ],
};
