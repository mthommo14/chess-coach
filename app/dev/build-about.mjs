// Writes public/about.html, the "About and licences" page, from THIRD_PARTY_NOTICES.md. It is a plain file, so it is
// there without signing in. Run from app/ after changing the notices: npm run about
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { marked } from 'marked';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');

export function aboutPage() {
  const notices = marked.parse(readFileSync(join(app, 'THIRD_PARTY_NOTICES.md'), 'utf8').replace(/^# .*\n+/, ''), { gfm: true });
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>About ChessBrain</title>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <style>
      :root { color-scheme: light dark; --ground: #f4f5f7; --text: #1a1d23; --soft: #5b616d; --line: #d9dce2; --link: #1f5fd0; }
      @media (prefers-color-scheme: dark) { :root { --ground: #111316; --text: #eceef2; --soft: #a3a9b5; --line: #2a2e36; --link: #88b3ff; } }
      @font-face { font-family: Inter; src: url(/fonts/inter.woff2) format('woff2'); font-weight: 100 900; font-display: swap; }
      body { max-width: 680px; margin: 0 auto; padding: 40px 20px 80px; background: var(--ground); color: var(--text); font: 15px/1.55 Inter, system-ui, sans-serif; overflow-wrap: anywhere; }
      h1 { margin: 24px 0 8px; font-size: 26px; line-height: 1.2; }
      h2 { margin: 36px 0 8px; padding-top: 20px; border-top: 1px solid var(--line); font-size: 17px; }
      a { color: var(--link); }
      pre { padding: 14px 16px; border: 1px solid var(--line); border-radius: 8px; color: var(--soft); font-size: 12px; line-height: 1.5; white-space: pre-wrap; }
      code { font-size: 0.92em; }
    </style>
  </head>
  <body>
    <a href="/">Back to ChessBrain</a>
    <h1>About ChessBrain</h1>
    <p>ChessBrain is free software under the GNU Affero General Public License, version 3 or later. Whoever runs this copy must give you its source code if you ask. It comes without any warranty.</p>
    <p>It is built with the work below. The Python and JavaScript packages it uses are listed in the source code. All the licences are also <a href="/notices.txt">on one page of plain text</a>.</p>
    ${notices.trim()}
  </body>
</html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(join(app, 'public', 'about.html'), aboutPage());
