// Fetches the piece sets of Appearance that other people drew, unchanged, from Lichess's repository at a fixed commit.
// Their licences are beside them and in THIRD_PARTY_NOTICES.md. Run from app/: npm run pieces:fetch
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const COMMIT = '63d3e5025b18497003f2590959d7f00e48ebbd89';
const SETS = ['chessnut', 'celtic', 'fantasy', 'spatial'];
const PIECES = ['w', 'b'].flatMap((side) => ['K', 'Q', 'R', 'B', 'N', 'P'].map((piece) => side + piece));
const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'pieces');

for (const set of SETS) {
  await mkdir(join(target, set), { recursive: true });
  for (const piece of PIECES) {
    const url = `https://raw.githubusercontent.com/lichess-org/lila/${COMMIT}/public/piece/${set}/${piece}.svg`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    await writeFile(join(target, set, `${piece}.svg`), await response.text());
  }
  console.log(`${set}: ${PIECES.length} pieces`);
}
