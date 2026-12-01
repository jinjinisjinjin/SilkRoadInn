const fs = require('node:fs');
const path = require('node:path');
const sharp = require('../../../game/playable-v0.1/node_modules/sharp');

async function main() {
  const root = path.resolve(__dirname, '..');
  const source = path.join(root, 'resources/innkeeper-icon.png');
  const res = path.join(root, 'android/app/src/main/res');
  const densities = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [density, size] of Object.entries(densities)) {
    const dir = path.join(res, `mipmap-${density}`);
    fs.mkdirSync(dir, { recursive: true });
    for (const name of ['ic_launcher.png', 'ic_launcher_round.png']) {
      await sharp(source).resize(size, size).png().toFile(path.join(dir, name));
    }
    // Adaptive launchers expose the center 72 of a 108dp canvas.
    // Retain the complete composition within that window for mask safety.
    const canvas = Math.round(size * 108 / 48);
    const artwork = Math.round(canvas * 72 / 108);
    const image = await sharp(source).resize(artwork, artwork).png().toBuffer();
    await sharp({ create: { width: canvas, height: canvas, channels: 4, background: '#67513a' } })
      .composite([{ input: image, gravity: 'centre' }]).png()
      .toFile(path.join(dir, 'ic_launcher_foreground.png'));
  }
  console.log('Generated launcher icons for all five Android densities.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
