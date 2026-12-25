// How large each file of a built app is, and how large it is on its way: node quick_bytes.js <folder> <out.json>
// Vercel sends Brotli; the server on this computer sends the files as they are, so the size is worked out here.
const { readdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { brotliCompressSync, constants } = require('node:zlib');

const [folder, out] = process.argv.slice(2);
const PACKED = /\.(woff2?|png|jpe?g|webp|avif|mp3|ogg)$/; // these are sent as they are
const sizes = {};
for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const file = join(entry.parentPath, entry.name);
  const bytes = readFileSync(file);
  const sent = PACKED.test(entry.name) ? bytes : brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } });
  sizes[file.slice(folder.length + 1).replaceAll('\\', '/')] = [bytes.length, sent.length];
}
writeFileSync(out, JSON.stringify(sizes));
