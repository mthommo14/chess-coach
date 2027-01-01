// Has this program and all it starts run on the fast cores. Windows keeps programs without a window on the slow ones until
// somebody asks, and Node cannot ask: engine/src/chess_coach/fullspeed.py does, and says more. Other systems have no such
// rule, and without the engine's packages it goes on as it is, only slower.
//
//   node -r ./dev/full-speed.js <script>
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const { dirname, join } = require('node:path');

const python = join(dirname(require.resolve('../package.json')), '..', 'engine', '.venv', 'Scripts', 'python.exe');

// Jest's own processes are started with the same `-r`, and have been asked for already.
if (process.platform === 'win32' && !process.env.AT_FULL_SPEED && existsSync(python)) {
  process.env.AT_FULL_SPEED = '1';
  spawn(python, ['-m', 'chess_coach.fullspeed', String(process.pid)], { stdio: 'ignore', windowsHide: true }).on('error', () => undefined).unref();
}
