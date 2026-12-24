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
      :root { color-scheme: light dark; --room: #f1f1f1; --sheet: #fdfdfd; --ink: #1e1e1e; --ink-2: #494949; --accent: #356bb1; }
      @media (prefers-color-scheme: dark) { :root { --room: #111111; --sheet: #1a1a1a; --ink: #ededed; --ink-2: #bebebe; --accent: #5f9bec; } }
      @font-face { font-family: 'Schibsted Grotesk'; src: url(/fonts/schibsted-grotesk.woff2) format('woff2'); font-weight: 400 900; font-display: swap; }
      body { max-width: 640px; margin: 0 auto; padding: 32px 20px 80px; background: var(--room); color: var(--ink); font: 430 15px/23px 'Schibsted Grotesk', system-ui, sans-serif; overflow-wrap: anywhere; }
      h1 { margin: 32px 0 8px; font: 620 24px/30px 'Schibsted Grotesk', system-ui, sans-serif; letter-spacing: -0.012em; }
      h2 { margin: 32px 0 8px; font: 620 17px/24px 'Schibsted Grotesk', system-ui, sans-serif; }
      p { margin: 0 0 12px; }
      a { color: var(--accent); }
      a:focus-visible { outline: 2px solid; outline-offset: 2px; }
      pre { margin: 12px 0; padding: 16px; border-radius: 14px; background: var(--sheet); color: var(--ink-2); font-size: 12px; line-height: 18px; white-space: pre-wrap; }
      code { font-size: 0.92em; }
    </style>
  </head>
  <body>
    <a href="/">Back to ChessBrain</a>
    <h1>About ChessBrain</h1>
    <p>ChessBrain is free software under the GNU Affero General Public License, version 3 or later. Whoever runs this copy must give you its source code if you ask, and a copy that is online says at the top of <a href="/notices.txt">its licences</a> where that is. It comes without any warranty.</p>
    <p>It is built with the work below. The Python and JavaScript packages it uses are listed in the source code. All the licences are also <a href="/notices.txt">on one page of plain text</a>.</p>
    ${notices.trim()}
  </body>
</html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(join(app, 'public', 'about.html'), aboutPage());
