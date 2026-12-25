// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

const { PACKAGES } = require('./dev/check-script');

const SHEETS = { regex: '\\.css$', message: 'styles/index.ts loads every style sheet, because it says their order.' };
const others = PACKAGES.map((name) => name.replaceAll('.', '\\.')).join('|');
const PHONE = { regex: `^(?!\\.|@/|(${others})(/|$))`, allowTypeImports: true, message: `A browser gets no packages but ${PACKAGES.join(', ')}: the phone app has its own.` };
const imports = (...patterns) => ({ 'no-restricted-imports': ['error', { patterns }] });

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*', 'node_modules/*'],
  },
  { files: ['src/**/*.{ts,tsx}'], ignores: ['src/features/desktop/styles/index.ts'], rules: imports(SHEETS) },
  // What a file of the workspace imports by way of another one is looked at when the app is built (dev/check-script.js).
  { files: ['src/features/{desktop,signin}/**/*.{ts,tsx}'], ignores: ['**/*.test.*', 'src/features/desktop/styles/index.ts'], rules: imports(SHEETS, PHONE) },
]);
