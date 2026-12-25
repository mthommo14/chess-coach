/// <reference types="node" />
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const app = join(__dirname, '..');
const withEnds = (ends: string, file: string) => readFileSync(join(app, file), 'utf8').replace(/\r?\n/g, ends);

/** The page that is made from these notices. Node makes it, as in `npm run about`, because Jest loads no such module. */
const MAKE = "import { readFileSync } from 'node:fs'; import { aboutPage } from './dev/build-about.mjs'; process.stdout.write(aboutPage(readFileSync(0, 'utf8')));";
const pageOf = (notices: string) => execFileSync(process.execPath, ['--input-type=module', '-e', MAKE], { cwd: app, input: notices, encoding: 'utf8' });

test.each([['\n'], ['\r\n']])('the About page is what the notices make, however their lines end: %j', (ends) => {
  const made = pageOf(withEnds(ends, 'THIRD_PARTY_NOTICES.md'));
  expect(made.match(/<h1>.*<\/h1>/g)).toEqual(['<h1>About ChessBrain</h1>']);
  expect(made).toBe(withEnds('\n', 'public/about.html'));
});
