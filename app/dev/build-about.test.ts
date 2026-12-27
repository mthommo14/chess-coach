/// <reference types="node" />
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const app = join(__dirname, '..');
const withEnds = (ends: string, file: string) => readFileSync(join(app, file), 'utf8').replace(/\r?\n/g, ends);

/** The page that is made from this text. Node makes it, as in `npm run about`, because Jest loads no such module. */
const pageOf = (make: string, text: string) => {
  const script = `import { readFileSync } from 'node:fs'; import { ${make} } from './dev/build-about.mjs'; process.stdout.write(${make}(readFileSync(0, 'utf8')));`;
  return execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: app, input: text, encoding: 'utf8' });
};

test.each([
  ['aboutPage', 'THIRD_PARTY_NOTICES.md', 'public/about.html', 'About ChessBrain', '\n'],
  ['aboutPage', 'THIRD_PARTY_NOTICES.md', 'public/about.html', 'About ChessBrain', '\r\n'],
  ['privacyPage', 'PRIVACY.md', 'public/privacy.html', 'What I keep about you', '\n'],
  ['privacyPage', 'PRIVACY.md', 'public/privacy.html', 'What I keep about you', '\r\n'],
])('%s is what its text makes, however the lines end: %s, %s, %s, %j', (make, from, to, title, ends) => {
  const made = pageOf(make, withEnds(ends, from));
  expect(made.match(/<h1>.*<\/h1>/g)).toEqual([`<h1>${title}</h1>`]);
  expect(made).toBe(withEnds('\n', to));
});
