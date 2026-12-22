// Starts the mock backend and the Expo dev server pointed at it, for working without the
// real backend. Extra arguments go to `expo start`, for example `--web` or `--tunnel`.
//
//   npm run start:mock -- --web
//
// Never set CI=1 here: it turns off reload in Expo Go.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.MOCK_API_PORT ?? '8010';

const mock = spawn(process.execPath, [join(appDir, 'dev', 'mock-api.mjs'), '--port', port], {
  cwd: appDir,
  stdio: 'inherit',
});
// Run the project's own Expo CLI with Node directly (what `npx expo` resolves to), no shell.
const expo = spawn(process.execPath, [join(appDir, 'node_modules', 'expo', 'bin', 'cli'), 'start', ...process.argv.slice(2)], {
  cwd: appDir,
  stdio: 'inherit',
  env: { ...process.env, CHESS_COACH_API_TARGET: `http://127.0.0.1:${port}` },
});

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  mock.kill();
  expo.kill();
  process.exit(code);
}
mock.on('exit', (code) => stop(code ?? 0));
expo.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
