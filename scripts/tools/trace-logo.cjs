// Vectoriza un logo PNG de dos colores (tinta y acento) a SVG. Herramienta de una vez, fuera del
// build: sus dependencias no están en package.json. Uso (en una carpeta temporal):
//   npm i potrace@2.1.8 && node trace-logo.cjs <logo.png> <salida.svg>
// Separa la capa oscura y la roja, amplía y suaviza antes de trazar, y cambia las manchas rojas
// de menos de 15 px por un destello de cuatro puntas (el trazo del logo de Mala MAKEUP).
/* eslint-disable */
const Jimp = require('jimp');
const potrace = require('potrace');
const SRC = process.argv[2];
const OUT = process.argv[3];
const SCALE = 4;

const trace = (img, opts) =>
  new Promise((ok, ko) => potrace.trace(img, opts, (err, svg) => (err ? ko(err) : ok(svg))));
const pathOf = (svg) => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]).join(' ');

(async () => {
  const src = await Jimp.read(SRC);
  src.resize(src.bitmap.width * SCALE, src.bitmap.height * SCALE, Jimp.RESIZE_BICUBIC);
  src.blur(2);
  const { width, height } = src.bitmap;
  const black = new Jimp(width, height, 0xffffffff);
  const red = new Jimp(width, height, 0xffffffff);
  let minX = width,
    minY = height,
    maxX = 0,
    maxY = 0;
  src.scan(0, 0, width, height, (x, y, i) => {
    const [r, g, b] = [src.bitmap.data[i], src.bitmap.data[i + 1], src.bitmap.data[i + 2]];
    const isRed = r > 120 && r - g > 60 && r - b > 50;
    const isDark = !isRed && r < 110 && g < 110 && b < 110;
    if (isRed) red.setPixelColor(0x000000ff, x, y);
    if (isDark) black.setPixelColor(0x000000ff, x, y);
    if (isRed || isDark) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  });
  const tiny = [];
  const seen = new Uint8Array(width * height);
  const isRedPx = (x, y) => red.getPixelColor(x, y) >>> 8 === 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (seen[y * width + x] || !isRedPx(x, y)) continue;
      const stack = [[x, y]];
      const pts = [];
      seen[y * width + x] = 1;
      while (stack.length) {
        const [cx, cy] = stack.pop();
        pts.push([cx, cy]);
        for (const [nx, ny] of [
          [cx + 1, cy],
          [cx - 1, cy],
          [cx, cy + 1],
          [cx, cy - 1],
        ]) {
          if (
            nx < 0 ||
            ny < 0 ||
            nx >= width ||
            ny >= height ||
            seen[ny * width + nx] ||
            !isRedPx(nx, ny)
          )
            continue;
          seen[ny * width + nx] = 1;
          stack.push([nx, ny]);
        }
      }
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const box = {
        x0: Math.min(...xs),
        x1: Math.max(...xs),
        y0: Math.min(...ys),
        y1: Math.max(...ys),
      };
      // Solo lo que mide menos de 15 px del original: el destello que el PNG dejó como puntito.
      if (Math.max(box.x1 - box.x0, box.y1 - box.y0) < 15 * SCALE) {
        tiny.push({
          cx: (box.x0 + box.x1) / 2,
          cy: (box.y0 + box.y1) / 2,
          size: Math.max(box.x1 - box.x0, box.y1 - box.y0),
        });
        for (const [px, py] of pts) red.setPixelColor(0xffffffff, px, py);
      }
    }
  console.log('manchas chicas:', tiny.map((t) => Math.round(t.size)).join(', '));
  const opts = {
    turdSize: 40,
    optTolerance: 0.8,
    alphaMax: 1.1,
    threshold: 128,
    color: 'black',
    background: 'transparent',
  };
  const blackD = pathOf(await trace(black, opts));
  const redD = pathOf(await trace(red, { ...opts, turdSize: 8 }));
  const starD = ({ cx, cy, size }) => {
    const k = (size * 1.6) / 21;
    const t = (x, y) => `${(cx + (x - 12) * k).toFixed(1)} ${(cy + (y - 12) * k).toFixed(1)}`;
    return `M${t(12, 1.5)} C${t(12.9, 8)} ${t(16, 11.1)} ${t(22.5, 12)} C${t(16, 12.9)} ${t(12.9, 16)} ${t(12, 22.5)} C${t(11.1, 16)} ${t(8, 12.9)} ${t(1.5, 12)} C${t(8, 11.1)} ${t(11.1, 8)} ${t(12, 1.5)} Z`;
  };
  const stars = tiny.map(starD).join(' ');
  const pad = 12 * SCALE;
  const vb = [minX - pad, minY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" role="img" aria-label="Mala MAKEUP">
  <path fill="#111111" fill-rule="evenodd" d="${blackD}"/>
  <path fill="#B3121D" fill-rule="evenodd" d="${redD} ${stars}"/>
</svg>
`;
  require('fs').writeFileSync(OUT, svg);
  console.log('viewBox', vb.join(' '), 'bytes', svg.length);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
