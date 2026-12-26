// Beside each file of the app's tests while `tidy_jest.js` takes a record: which lines each test ran. Jest itself only
// tells it for the whole file. Its counters are read after every test, and what went up since the last time ran.
const fs = require('node:fs');
const path = require('node:path');

const before = new Map();
const ran = {};

function since(name) {
  const mine = (ran[name] ??= {});
  for (const [file, { s, statementMap }] of Object.entries(globalThis.__coverage__ ?? {})) {
    const old = before.get(file) ?? {};
    const lines = new Set(mine[file]);
    for (const [n, count] of Object.entries(s)) if (count > (old[n] ?? 0)) lines.add(statementMap[n].start.line);
    before.set(file, { ...s });
    if (lines.size > 0) mine[file] = [...lines];
  }
}

beforeAll(() => since(''));
afterEach(() => since(expect.getState().currentTestName ?? ''));
afterAll(() => {
  since('');
  fs.writeFileSync(`${globalThis.__tidy}.${path.basename(expect.getState().testPath)}.lines`, JSON.stringify(ran));
});
