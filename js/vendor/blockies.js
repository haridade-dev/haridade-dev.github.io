/**
 * Blockies identicons — ES-module port of download13/blockies.
 *
 * Usage: create({ seed, size: 16 }) -> <canvas> (16 blocks * scale 4 = 64px)
 */

// Xorshift PRNG state: [x, y, z, w] 32-bit values.
const randseed = new Array(4).fill(0);

function seedrand(seed) {
  for (let i = 0; i < randseed.length; i++) randseed[i] = 0;
  for (let i = 0; i < seed.length; i++) {
    randseed[i % 4] = ((randseed[i % 4] << 5) - randseed[i % 4]) + seed.charCodeAt(i);
  }
}

function rand() {
  const t = randseed[0] ^ (randseed[0] << 11);
  randseed[0] = randseed[1];
  randseed[1] = randseed[2];
  randseed[2] = randseed[3];
  randseed[3] = randseed[3] ^ (randseed[3] >> 19) ^ t ^ (t >> 8);
  return (randseed[3] >>> 0) / ((1 << 31) >>> 0);
}

function createColor() {
  const h = Math.floor(rand() * 360); // hue: the whole color spectrum
  const s = `${rand() * 60 + 40}%`; // saturation 40-100: avoids greyish colors
  const l = `${(rand() + rand() + rand() + rand()) * 25}%`; // lightness, bell distribution
  return `hsl(${h},${s},${l})`;
}

function buildImageData(size) {
  const width = size; // only square icons are supported
  const height = size;
  const mathWidth = Math.ceil(width / 2);
  const mirrorWidth = width - mathWidth;

  const imageData = [];
  for (let y = 0; y < height; y++) {
    let row = [];
    for (let x = 0; x < mathWidth; x++) {
      // foreground/background ~43% probability (1/2.3), spot color ~13%
      row[x] = Math.floor(rand() * 2.3);
    }
    const mirrored = row.slice(0, mirrorWidth).reverse();
    row = row.concat(mirrored);
    imageData.push(...row);
  }
  return imageData;
}

/** Render an icon into an existing canvas. */
export function render(options = {}, canvas) {
  const seed = options.seed || Math.floor(Math.random() * Math.pow(10, 16)).toString(16);
  const size = options.size || 8;
  const scale = options.scale || 4;

  seedrand(seed);

  const color = options.color || createColor();
  const bgcolor = options.bgcolor || createColor();
  const spotcolor = options.spotcolor || createColor();
  const imageData = buildImageData(size);
  const width = Math.sqrt(imageData.length);

  canvas.width = canvas.height = size * scale;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bgcolor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;

  for (let i = 0; i < imageData.length; i++) {
    if (!imageData[i]) continue; // 0 = leave the background
    const row = Math.floor(i / width);
    const col = i % width;
    ctx.fillStyle = imageData[i] === 1 ? color : spotcolor;
    ctx.fillRect(col * scale, row * scale, scale, scale);
  }
  return canvas;
}

/** Create a new canvas holding the icon for `options`. */
export function create(options = {}) {
  return render(options, document.createElement('canvas'));
}
