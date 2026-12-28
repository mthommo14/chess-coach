// Writes public/about.html, the "About and licences" page, from THIRD_PARTY_NOTICES.md, and public/privacy.html, "What I
// keep about you", from PRIVACY.md. They are plain files, so they are there without signing in. Run from app/ after
// changing one of those texts: npm run about
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { marked } from 'marked';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');

const textOf = (file) => readFileSync(join(app, file), 'utf8');
/** Without its title, which each page has of its own. On Windows a checkout may end its lines with a carriage return as well. */
const bodyOf = (markdown) => marked.parse(markdown.replace(/^# .*(\r?\n)+/, ''), { gfm: true }).trim();

export const aboutPage = (markdown = textOf('THIRD_PARTY_NOTICES.md')) =>
  pageOf('About ChessBrain', `<p>ChessBrain is free software under the GNU Affero General Public License, version 3 or later. Whoever runs this copy must give you its source code if you ask, and a copy that is online says at the top of <a href="/notices.txt">its licences</a> where that is. It comes without any warranty.</p>
    <p>It is built with the work below. The Python and JavaScript packages it uses are listed in the source code. All the licences are also <a href="/notices.txt">on one page of plain text</a>.</p>
    ${bodyOf(markdown)}`);

export const privacyPage = (markdown = textOf('PRIVACY.md')) => pageOf('What I keep about you', bodyOf(markdown));

function pageOf(title, body) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <style>
      /* A sheet on the green table, in the colours of src/features/desktop/styles/tokens.css. */
      :root { color-scheme: light dark; --table: #2f5546; --sheet: #fdfdfb; --sunk: #f1f3ef; --ink: #17211c; --ink-2: #47524c; --pen: #1d43ad; }
      @media (prefers-color-scheme: dark) { :root { --table: #15211c; --sheet: #243029; --sunk: #2e3b34; --ink: #eef0e8; --ink-2: #c0c8c2; --pen: #afc1ff; } }
      @font-face { font-family: 'Commissioner'; src: url(/fonts/commissioner.woff2) format('woff2'); font-weight: 400 750; font-display: swap; }
      @font-face { font-family: 'Commissioner Title'; src: url(/fonts/commissioner.woff2) format('woff2'); font-weight: 400 750; font-variation-settings: 'FLAR' 100, 'VOLM' 25; font-display: swap; }
      * { box-sizing: border-box; }
      html { background: var(--table); }
      body { max-width: 744px; margin: 32px auto 64px; padding: 32px 40px 48px; border-radius: 14px; background: var(--sheet); color: var(--ink); font: 430 16px/25px 'Commissioner', system-ui, sans-serif; overflow-wrap: anywhere; }
      @media (max-width: 780px) { body { margin: 0; padding: 24px 20px 48px; border-radius: 0; } }
      h1 { margin: 24px 0 8px; font: 640 30px/36px 'Commissioner Title', system-ui, sans-serif; }
      h2 { margin: 40px 0 8px; font: 640 19px/25px 'Commissioner Title', system-ui, sans-serif; }
      p { margin: 0 0 12px; }
      ul { margin: 0 0 12px; padding-left: 20px; }
      li { margin-bottom: 8px; }
      li::marker { color: var(--ink-2); }
      strong { font-weight: 640; }
      a { color: var(--pen); text-underline-offset: 3px; }
      a:focus-visible { outline: 2px solid; outline-offset: 2px; border-radius: 2px; }
      pre { margin: 12px 0; padding: 16px; border-radius: 12px; background: var(--sunk); color: var(--ink-2); font-size: 13px; line-height: 19px; white-space: pre-wrap; }
      code { font-size: 0.92em; }
    </style>
  </head>
  <body>
    <a href="/">Back to ChessBrain</a>
    <h1>${title}</h1>
    ${body}
  </body>
</html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(app, 'public', 'about.html'), aboutPage());
  writeFileSync(join(app, 'public', 'privacy.html'), privacyPage());
}
