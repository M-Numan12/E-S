// Pure Node.js generator for Haji Cement Traders (HCT) iPhone, Android, PWA & Favicon icons.
// Produces apple-touch-icon.png (180x180), logo192.png, logo512.png, logo.png, favicon-32x32.png, and favicon.ico.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Precompute CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([lenBuf, body, crcBuf]);
}

function encodeRgbPng(width, height, rgbBuffer) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter type 0 (None)
    rgbBuffer.copy(raw, rowOff + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // color type: Truecolor RGB (opaque, ideal for iOS apple-touch-icon)
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const compressed = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0))
  ]);
}

function encodeIcoFromPngs(entries) {
  // entries: [{ size, pngBuffer }]
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const { size, pngBuffer } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4);  // color planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(pngBuffer.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += pngBuffer.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.pngBuffer)]);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(c1, c2, t) {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    lerp(c1[0], c2[0], clamped),
    lerp(c1[1], c2[1], clamped),
    lerp(c1[2], c2[2], clamped)
  ];
}

function gradient3(c0, c1, c2, midStop, t) {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= midStop) {
    return lerpColor(c0, c1, clamped / midStop);
  }
  return lerpColor(c1, c2, (clamped - midStop) / (1 - midStop));
}

// Signed distance to axis-aligned rounded rectangle (<= 0 means inside)
function sdRoundedBox(px, py, x1, y1, x2, y2, r) {
  const cx = (x1 + x2) * 0.5;
  const cy = (y1 + y2) * 0.5;
  const bx = (x2 - x1) * 0.5 - r;
  const by = (y2 - y1) * 0.5 - r;
  const qx = Math.abs(px - cx) - bx;
  const qy = Math.abs(py - cy) - by;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

// Exact geometry matching ht-logo.svg (120x120 coordinate space)
const BG_0 = [17, 17, 19];       // #111113
const BG_1 = [39, 39, 42];       // #27272a
const BG_2 = [20, 20, 23];       // #141417

const GOLD_0 = [253, 230, 138];  // #fde68a
const GOLD_1 = [245, 158, 11];   // #f59e0b
const GOLD_2 = [217, 119, 6];    // #d97706

const BORDER_0 = [251, 191, 36]; // #fbbf24
const BORDER_1 = [217, 119, 6];  // #d97706
const BORDER_2 = [146, 64, 14];  // #92400e

const WHITE = [255, 255, 255];

// Center C arc parameters
const C_CX = 60.5;
const C_CY = 59.0;
const C_RX_MID = 11.1;
const C_RY_MID = 20.6;
const C_HALF_STROKE = 3.9;
const C_OPEN_ANGLE = 0.72; // radians (~41 deg)
const C_TIP_X = C_CX + C_RX_MID * Math.cos(C_OPEN_ANGLE);
const C_TIP_Y_TOP = C_CY - C_RY_MID * Math.sin(C_OPEN_ANGLE);
const C_TIP_Y_BOT = C_CY + C_RY_MID * Math.sin(C_OPEN_ANGLE);

function isInsideLetterC(x, y) {
  // Check rounded end-caps at open tips first
  if (Math.hypot(x - C_TIP_X, y - C_TIP_Y_TOP) <= C_HALF_STROKE) return true;
  if (Math.hypot(x - C_TIP_X, y - C_TIP_Y_BOT) <= C_HALF_STROKE) return true;

  const dx = x - C_CX;
  const dy = y - C_CY;
  const angle = Math.atan2(dy, dx);
  // Open gap on the right side
  if (Math.abs(angle) < C_OPEN_ANGLE) return false;

  // Approximate distance to ellipse centerline using normalized radius
  const rxOut = C_RX_MID + C_HALF_STROKE;
  const ryOut = C_RY_MID + C_HALF_STROKE;
  const rxIn = C_RX_MID - C_HALF_STROKE;
  const ryIn = C_RY_MID - C_HALF_STROKE;

  const outVal = (dx * dx) / (rxOut * rxOut) + (dy * dy) / (ryOut * ryOut);
  const inVal = (dx * dx) / (rxIn * rxIn) + (dy * dy) / (ryIn * ryIn);
  return outVal <= 1.0 && inVal >= 1.0;
}

function sampleLogoColor(x, y) {
  const diagT = (x + y) / 240.0;
  let col = gradient3(BG_0, BG_1, BG_2, 0.55, diagT);

  // Gold rounded outer frame (inset slightly so iOS squircle mask keeps it crisp)
  const dOuter = sdRoundedBox(x, y, 5.5, 5.5, 114.5, 114.5, 22);
  if (Math.abs(dOuter) <= 1.75) {
    col = gradient3(BORDER_0, BORDER_1, BORDER_2, 0.5, diagT);
  }

  // Subtle inner architectural hairline
  const dInner = sdRoundedBox(x, y, 11, 11, 109, 109, 17);
  if (Math.abs(dInner) <= 0.65) {
    col = lerpColor(col, WHITE, 0.12);
  }

  // Letter H (Pure White)
  if (
    sdRoundedBox(x, y, 16, 34, 23.5, 84, 2) <= 0 ||
    sdRoundedBox(x, y, 32, 34, 39.5, 84, 2) <= 0 ||
    (x >= 22.5 && x <= 33 && y >= 54.5 && y <= 63)
  ) {
    return WHITE;
  }

  // Center Letter C (Champagne Gold)
  if (isInsideLetterC(x, y)) {
    const cT = ((x - 45) + (y - 34)) / 80.0;
    return gradient3(GOLD_0, GOLD_1, GOLD_2, 0.48, cT);
  }

  // Letter T (Pure White)
  if (
    sdRoundedBox(x, y, 77, 34, 104, 42.5, 2) <= 0 ||
    sdRoundedBox(x, y, 86.75, 41, 94.25, 84, 2) <= 0
  ) {
    return WHITE;
  }

  // Gold Foundation Bar
  if (sdRoundedBox(x, y, 16, 93, 104, 97.5, 2.25) <= 0) {
    const barT = (x - 16) / 88.0;
    return gradient3(GOLD_0, GOLD_1, GOLD_2, 0.48, barT);
  }

  return col;
}

function renderIconRgb(size, samplesPerAxis = 3) {
  const rgb = Buffer.alloc(size * size * 3);
  const invN = 1 / (samplesPerAxis * samplesPerAxis);
  const scale = 120.0 / size;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < samplesPerAxis; sy++) {
        const y = (py + (sy + 0.5) / samplesPerAxis) * scale;
        for (let sx = 0; sx < samplesPerAxis; sx++) {
          const x = (px + (sx + 0.5) / samplesPerAxis) * scale;
          const c = sampleLogoColor(x, y);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      }
      const idx = (py * size + px) * 3;
      rgb[idx] = Math.round(r * invN);
      rgb[idx + 1] = Math.round(g * invN);
      rgb[idx + 2] = Math.round(b * invN);
    }
  }
  return rgb;
}

function generateAllIcons() {
  const publicDir = path.join(__dirname, '..', 'public');
  if (!fs.existsSync(publicDir)) {
    fs.mkdirSync(publicDir, { recursive: true });
  }

  const png32 = encodeRgbPng(32, 32, renderIconRgb(32, 4));
  const png64 = encodeRgbPng(64, 64, renderIconRgb(64, 3));
  const png180 = encodeRgbPng(180, 180, renderIconRgb(180, 3));
  const png192 = encodeRgbPng(192, 192, renderIconRgb(192, 3));
  const png512 = encodeRgbPng(512, 512, renderIconRgb(512, 2));
  const icoBuf = encodeIcoFromPngs([
    { size: 32, pngBuffer: png32 },
    { size: 64, pngBuffer: png64 }
  ]);

  fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), png180);
  fs.writeFileSync(path.join(publicDir, 'logo192.png'), png192);
  fs.writeFileSync(path.join(publicDir, 'logo512.png'), png512);
  fs.writeFileSync(path.join(publicDir, 'logo.png'), png512);
  fs.writeFileSync(path.join(publicDir, 'favicon-32x32.png'), png32);
  fs.writeFileSync(path.join(publicDir, 'favicon.ico'), icoBuf);

  console.log('✅ Generated Haji Cement Traders (HCT) PNG & ICO icons in client/public/');
}

generateAllIcons();
