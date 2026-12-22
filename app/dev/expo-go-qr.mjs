// Writes a QR code of the Expo Go link as a PNG, for scripts/start.ps1.
// Usage: node dev/expo-go-qr.mjs <exp://link> <output.png>
import QRCode from 'qrcode';

const [link, output] = process.argv.slice(2);
if (!link || !output) {
  console.error('Usage: node dev/expo-go-qr.mjs <exp://link> <output.png>');
  process.exit(2);
}

// A quiet zone of 4 modules and 12 pixels a module scan easily from a laptop screen.
await QRCode.toFile(output, link, { type: 'png', errorCorrectionLevel: 'M', margin: 4, scale: 12 });
console.log(`QR code written to ${output}`);
