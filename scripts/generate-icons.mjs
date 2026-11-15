// One-off generator for the app icons: public/icons/*.png and app/apple-icon.png.
// Draws the Sethly mark (a 3x3 grid of rounded tiles) on white, with Node built-ins only.
// Run: node scripts/generate-icons.mjs
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "public", "icons");
const NAVY = [0x19, 0x1d, 0x3d];
const ORANGE = [0xf9, 0x90, 0x0f];
const TEAL = [0x29, 0xc3, 0xb8];
const WHITE = [0xff, 0xff, 0xff];
// Row by row, as in the logo: three orange, orange-navy-teal, three navy.
const GRID = [
  [ORANGE, ORANGE, ORANGE],
  [ORANGE, NAVY, TEAL],
  [NAVY, NAVY, NAVY],
];
const SS = 4; // supersampling per axis for smooth edges

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter: none
    rgba.copy(raw, y * stride + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Is the unit-square point inside a rounded square of this radius (0 = full bleed)? */
function inRounded(x, y, x0, y0, w, radius) {
  if (x < x0 || y < y0 || x > x0 + w || y > y0 + w) return false;
  if (radius === 0) return true;
  const cx = Math.min(Math.max(x, x0 + radius), x0 + w - radius);
  const cy = Math.min(Math.max(y, y0 + radius), y0 + w - radius);
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}

/** Colour of the mark at this unit-square point, or null outside every tile. */
function markColour(x, y, markSize) {
  const tile = markSize / (3 + 2 * 0.108);
  const gap = tile * 0.108;
  const start = (1 - markSize) / 2;
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const x0 = start + col * (tile + gap);
      const y0 = start + row * (tile + gap);
      if (inRounded(x, y, x0, y0, tile, tile * 0.254)) return GRID[row][col];
    }
  }
  return null;
}

function draw(size, { radius, markSize }) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let inside = 0;
      const sum = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          if (!inRounded(x, y, 0, 0, 1, radius)) continue;
          inside++;
          const colour = markColour(x, y, markSize) ?? WHITE;
          for (let c = 0; c < 3; c++) sum[c] += colour[c];
        }
      }
      if (inside === 0) continue;
      const i = (py * size + px) * 4;
      for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(sum[c] / inside);
      rgba[i + 3] = Math.round((inside / (SS * SS)) * 255);
    }
  }
  return encodePng(size, rgba);
}

mkdirSync(OUT, { recursive: true });
const targets = [
  // "any" icons: a white rounded tile with the mark inside.
  [join(OUT, "icon-192.png"), 192, { radius: 0.22, markSize: 0.64 }],
  [join(OUT, "icon-512.png"), 512, { radius: 0.22, markSize: 0.64 }],
  // Maskable: full bleed, mark kept inside the 80% safe zone.
  [join(OUT, "icon-maskable-192.png"), 192, { radius: 0, markSize: 0.52 }],
  [join(OUT, "icon-maskable-512.png"), 512, { radius: 0, markSize: 0.52 }],
  // iOS rounds the corners itself.
  [join(ROOT, "app", "apple-icon.png"), 180, { radius: 0, markSize: 0.6 }],
];
for (const [file, size, options] of targets) {
  writeFileSync(file, draw(size, options));
  console.log(`wrote ${file.slice(ROOT.length + 1)}`);
}
