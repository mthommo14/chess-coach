// Draws the app's icons, the splash image and the favicon from the sign in Brand.tsx, so there is one drawing of it.
// It needs a Chrome to draw with. Run from app/: CHROME=/path/to/chrome npm run icons
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.env.CHROME;
if (!chrome) throw new Error('Say where Chrome is: CHROME=/path/to/chrome npm run icons');

// The first thread's blue, as styles/tokens.css has it in light and in dark, and the sheet it stands on.
const BLUE = '#356bb1';
const BLUE_IN_THE_DARK = '#5f9bec';
const GROUND = '#fcfcfd';

const sign = readFileSync(join(app, 'src/features/desktop/Brand.tsx'), 'utf8').match(/const SIGN =\s*'([^']+)'/)[1];
/** What the drawing fills of its box of 24. */
const [LEFT, TOP, WIDTH, HEIGHT] = [2, 2, 20, 20.45];

/** The sign in the middle of a square, as high as `share` of it. */
function square(size, share, { fill = BLUE, ground = '', style = '' } = {}) {
  const scale = (size * share) / HEIGHT;
  const n = (value) => String(Math.round(value * 1000) / 1000);
  const x = n((size - WIDTH * scale) / 2 - LEFT * scale);
  const y = n((size - HEIGHT * scale) / 2 - TOP * scale);
  const back = ground ? `<rect width="${size}" height="${size}" fill="${ground}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="ChessBrain"><title>ChessBrain</title>${style}${back}<path fill="${fill}" fill-rule="evenodd" transform="translate(${x} ${y}) scale(${n(scale)})" d="${sign}"/></svg>\n`;
}

const work = mkdtempSync(join(tmpdir(), 'icons-'));
function png(file, size, svg) {
  const page = join(work, 'page.html');
  writeFileSync(page, `<!doctype html><style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  execFileSync(
    chrome,
    ['--headless', '--no-sandbox', '--disable-gpu', '--force-color-profile=srgb', '--hide-scrollbars', '--default-background-color=00000000',
      `--window-size=${size},${size}`, `--screenshot=${join(app, file)}`, pathToFileURL(page).href],
    { stdio: 'ignore' },
  ); // prettier-ignore
}

// A browser's tab can be dark too, so there the sign is lighter.
const dark = `<style>@media (prefers-color-scheme: dark) { path { fill: ${BLUE_IN_THE_DARK} } }</style>`;
writeFileSync(join(app, 'public/favicon.svg'), square(32, 0.94, { style: dark }));
png('public/apple-touch-icon.png', 180, square(180, 0.62, { ground: GROUND }));
png('assets/images/icon.png', 1024, square(1024, 0.62, { ground: GROUND }));
// Android cuts its icons to a shape: only the middle two thirds are sure to show.
png('assets/images/android-icon-foreground.png', 512, square(512, 0.44));
png('assets/images/android-icon-background.png', 512, square(512, 0, { ground: GROUND }));
png('assets/images/android-icon-monochrome.png', 432, square(432, 0.44, { fill: '#fff' }));
png('assets/images/splash-icon.png', 228, square(228, 1));
rmSync(work, { recursive: true });
