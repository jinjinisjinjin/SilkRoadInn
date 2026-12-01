import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";

const root = resolve(import.meta.dirname, "..");
const app = readFileSync(resolve(root, "app.js"), "utf8");
const source = app.match(/const LONGSCROLL_REPAIRED_SOURCE = `\$\{LONGSCROLL_ROOT\}\/([^`]+)`;/);
assert.ok(source, "The repaired panorama must have an identifiable asset source");
const index = readFileSync(resolve(root, "index.html"), "utf8");
const finaleCss = readFileSync(resolve(root, "inn-finale.css"), "utf8");
const foreground = index.match(/class="inn-finale-after"\s+src="([^"]+)"/);
const backdropRule = finaleCss.match(/\.inn-finale-stage::before\s*\{([^}]+)\}/);
const backdrop = backdropRule?.[1].match(/url\(["']?([^"')]+)["']?\)/);
assert.ok(foreground && backdrop, "Both completed finale views must expose their artwork references");
const references = process.argv[2] ? [process.argv[2]] : [
  `assets/longscroll/${source[1]}`,
  foreground[1],
  backdrop[1],
];
for (const reference of references) {
  const file = resolve(root, reference);
  const metadata = await sharp(file).metadata();
  assert.equal(metadata.width, 1254, `${reference}: repaired art must retain mask coordinates`);
  assert.equal(metadata.height, 1254, `${reference}: repaired art must retain mask coordinates`);
  if (metadata.hasAlpha) {
    const stats = await sharp(file).stats();
    assert.equal(stats.channels.at(-1).min, 255,
      `${reference}: completed artwork must be opaque; striped alpha holes expose the damaged base`);
  }
}
console.log(`Panorama: ${references.length} completed-view references are opaque and preserve 1254×1254 coordinates.`);
