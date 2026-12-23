// Draws the app's icons, the splash image and the favicon from the mark in Brand.tsx, so there is one drawing of it.
// It needs a Chrome to draw with. Run from app/: CHROME=/path/to/chrome npm run icons
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.env.CHROME;
if (!chrome) throw new Error('Say where Chrome is: CHROME=/path/to/chrome npm run icons');

const PAWN = '#e7e4dc';
const QUEEN = '#88b3ff';
const GROUND = '#111419';

const brand = readFileSync(join(app, 'src/features/desktop/Brand.tsx'), 'utf8');
const path = (name) => brand.match(new RegExp(`const ${name} =\\s*'([^']+)'`))[1];
const pawn = (fill) => `<g fill="${fill}"><path d="${path('PAWN')}"/><circle cx="32" cy="16" r="12"/></g>`;
const queen = (fill) =>
  `<g fill="${fill}"><path d="${path('QUEEN')}"/><circle cx="25" cy="-3" r="5.5"/><circle cx="5" cy="4.5" r="5"/><circle cx="45" cy="4.5" r="5"/></g>`;

// The pawn is 15 to 49 across and 4 to 60 down; the queen, moved 47 right, is 47 to 97 across and -8.5 to 60 down.
const pair = (one, two) => ({ art: `${pawn(one)}<g transform="translate(47 0)">${queen(two)}</g>`, box: [15, -8.5, 82, 68.5] });
const alone = (fill) => ({ art: queen(fill), box: [0, -8.5, 50, 68.5] });

/** The drawing in the middle of a square, as wide or high as `share` of it. */
function square(size, { art, box: [x, y, w, h] }, share, ground = '', radius = 0) {
  const scale = (size * share) / Math.max(w, h);
  const left = (size - w * scale) / 2 - x * scale;
  const top = (size - h * scale) / 2 - y * scale;
  const n = (value) => String(Math.round(value * 1000) / 1000);
  const back = ground ? `<rect width="${size}" height="${size}"${radius ? ` rx="${radius}"` : ''} fill="${ground}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="ChessBrain"><title>ChessBrain</title>${back}<g transform="translate(${n(left)} ${n(top)}) scale(${n(scale)})">${art}</g></svg>\n`;
}

const work = mkdtempSync(join(tmpdir(), 'icons-'));
function png(file, size, svg) {
  const page = join(work, 'page.html');
  writeFileSync(page, `<!doctype html><style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  execFileSync(
    chrome,
    ['--headless', '--no-sandbox', '--disable-gpu', '--force-color-profile=srgb', '--hide-scrollbars', '--default-background-color=00000000',
      `--window-size=${size},${size}`, `--screenshot=${join(app, file)}`, `file://${page}`],
    { stdio: 'ignore' },
  ); // prettier-ignore
}

// Both pieces turn to mush at 16 px, so a browser's tab has the queen alone.
writeFileSync(join(app, 'public/favicon.svg'), square(64, alone(QUEEN), 0.76, GROUND, 14));
png('public/apple-touch-icon.png', 180, square(180, pair(PAWN, QUEEN), 0.66, GROUND));
png('assets/images/icon.png', 1024, square(1024, pair(PAWN, QUEEN), 0.66, GROUND));
// Android cuts its icons to a shape: only the middle two thirds are sure to show.
png('assets/images/android-icon-foreground.png', 512, square(512, pair(PAWN, QUEEN), 0.5));
png('assets/images/android-icon-background.png', 512, square(512, { art: '', box: [0, 0, 1, 1] }, 1, GROUND));
png('assets/images/android-icon-monochrome.png', 432, square(432, pair('#fff', '#fff'), 0.5));
png('assets/images/splash-icon.png', 228, square(228, pair(PAWN, QUEEN), 1));
rmSync(work, { recursive: true });
