/**
 * Draws the Cast Atlas mark (boxes inside boxes, three people together and one elsewhere) into every
 * icon and splash screen of the website and the Android app: node scripts/generate-brand.js
 * Each file keeps the size it has. Change the mark here and in components/BrandIcon.tsx.
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.join(__dirname, '..');
const RUST = '#b5542b', PAPER = '#f3ebdd', ROOM = '#dccbad';
const BOXES = [[19, 19, 36, 62], [60, 19, 21, 27], [60, 51, 21, 30]];
const PEOPLE = [[37, 42, '#2c2319'], [28.5, 58, '#4f7579'], [45.5, 58, '#c19024'], [70.5, 66, RUST]];

/** The mark on a 100 by 100 grid. */
const mark = [
  `<rect x="10" y="10" width="80" height="80" rx="13" fill="${PAPER}"/>`,
  ...BOXES.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${ROOM}"/>`),
  ...PEOPLE.map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="7.2" fill="${c}"/>`),
].join('');

/** `share` of the shorter side is the mark; `shape` is what the colored background is cut to. */
function svg(w, h, { share, background, shape = 'full', tile }) {
  const s = Math.min(w, h) * share, at = `translate(${(w - s) / 2} ${(h - s) / 2}) scale(${s / 100})`;
  const back = !background ? '' : shape === 'round' ? `<circle cx="${w / 2}" cy="${h / 2}" r="${w / 2}" fill="${background}"/>`
    : `<rect width="${w}" height="${h}" rx="${shape === 'soft' ? w * 0.2 : 0}" fill="${background}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${back}<g transform="${at}">${tile ? `<rect width="100" height="100" rx="22" fill="${RUST}"/>` : ''}${mark}</g></svg>`;
}
const png = (w, h, options) => sharp(Buffer.from(svg(w, h, options))).png({ compressionLevel: 9 }).toBuffer();

async function redraw(file, options) {
  const { width, height } = await sharp(file).metadata();
  fs.writeFileSync(file, await png(width, height, options));
}

/** An .ico file is a small header in front of a PNG. */
function ico(image, size) {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head.writeUInt8(size, 6); head.writeUInt8(size, 7);
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(image.length, 14); head.writeUInt32LE(22, 18);
  return Buffer.concat([head, image]);
}

/** The Android launcher icon as a vector, so it's sharp at any size. The launcher cuts off all but the middle 66 of 108. */
function androidVector() {
  const rect = ([x, y, w, h], r, color) => `        <path android:fillColor="${color}" android:pathData="M${x + r},${y}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 ${-r},${r}h${2 * r - w}a${r},${r} 0 0 1 ${-r},${-r}v${2 * r - h}a${r},${r} 0 0 1 ${r},${-r}z" />`;
  const dot = ([x, y, color]) => `        <path android:fillColor="${color}" android:pathData="M${x - 7.2},${y}a7.2,7.2 0 1 0 14.4,0a7.2,7.2 0 1 0 -14.4,0z" />`;
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Made by scripts/generate-brand.js -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <group android:translateX="21" android:translateY="21" android:scaleX="0.66" android:scaleY="0.66">
${[rect([10, 10, 80, 80], 13, PAPER), ...BOXES.map((b) => rect(b, 5, ROOM)), ...PEOPLE.map(dot)].join('\n')}
    </group>
</vector>
`;
}

(async () => {
  const web = path.join(ROOT, 'public'), res = path.join(ROOT, 'android/app/src/main/res');
  fs.writeFileSync(path.join(web, 'icon.svg'), svg(100, 100, { share: 1, background: RUST, shape: 'soft' }));
  const icons = fs.readdirSync(path.join(web, 'icons')).filter((f) => f.endsWith('.png')).map((f) => path.join(web, 'icons', f));
  const splash = (file) => redraw(file, { share: 0.3, background: '#1a1612', tile: true });
  await Promise.all([
    ...icons.map((f) => (/splash/.test(f) ? splash(f) : redraw(f, /favicon/.test(f) ? { share: 1, background: RUST, shape: 'soft' } : { share: 0.8, background: RUST }))),
    ...['icon-192.png', 'icon-512.png'].map((f) => redraw(path.join(web, f), { share: 0.8, background: RUST })),
    ...fs.readdirSync(res).flatMap((dir) => fs.readdirSync(path.join(res, dir)).filter((f) => f.endsWith('.png')).map((f) => {
      const file = path.join(res, dir, f);
      if (f === 'splash.png') return splash(file);
      if (f.includes('foreground')) return redraw(file, { share: 0.61 });
      return redraw(file, { share: 0.86, background: RUST, shape: f.includes('round') ? 'round' : 'soft' });
    })),
  ]);
  fs.writeFileSync(path.join(web, 'icons/favicon.ico'), ico(await png(48, 48, { share: 1, background: RUST, shape: 'soft' }), 48));
  fs.writeFileSync(path.join(res, 'drawable/ic_launcher_foreground.xml'), androidVector());
  console.log('Icons and splash screens drawn.');
})();
