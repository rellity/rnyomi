// Generates the rnyomi logo (lowercase "rn" on a violet circle) and the app icons.
// Run from an empty folder: node tools/logo/generate-icons.js, then copy the PNGs and logo.svg into assets/.
const fs = require('fs');
const { chromium } = require('playwright');
// Glyphs on a 100x100 grid: monoline lowercase "rn", round caps.
const GLYPH = `<g fill="none" stroke="COLOR" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" transform="translate(-5.5 -4)">
  <path d="M28 70V38M28 51C28 42 34 38 41 38H44"/>
  <path d="M59 70V38M59 51C59 42 65 38 71.5 38C78 38 83 42.5 83 50V70"/>
</g>`;
const glyph = (c) => GLYPH.replace('COLOR', c);
const defs = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#7461E6"/><stop offset="1" stop-color="#4433A8"/></linearGradient></defs>`;
// circle radius in grid units; glyph scaled about the centre
const circle = (r, s = 1) => `${defs}<circle cx="50" cy="50" r="${r}" fill="url(#g)"/>
  <g transform="translate(50 50) scale(${s}) translate(-50 -50)">${glyph('#FFFFFF')}</g>`;
const svg = (body, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">${bg ? `<rect width="100" height="100" fill="${bg}"/>` : ''}${body}</svg>`;
const out = {
  // full-bleed circle logo (legacy icon, splash, favicon, docs)
  'logo.svg': svg(circle(50)),
  // adaptive icon: the visible mask is the centre 66.7%; the circle sits just inside it
  'android-icon-foreground.svg': svg(circle(33.5, 0.67)),
  'android-icon-background.svg': svg('', '#14121C'),
  'android-icon-monochrome.svg': svg(`<g transform="translate(50 50) scale(0.67) translate(-50 -50)">${glyph('#FFFFFF')}</g>`),
};
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const shot = async (name, size, file) => {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<html><body style="margin:0;background:transparent">${out[name].replace('width="100" height="100"', `width="${size}" height="${size}"`)}</body></html>`);
    await p.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  };
  for (const [n, s] of Object.entries(out)) fs.writeFileSync(n, s);
  await shot('logo.svg', 1024, 'icon.png');
  await shot('logo.svg', 1024, 'splash-icon.png');
  await shot('logo.svg', 48, 'favicon.png');
  await shot('android-icon-foreground.svg', 512, 'android-icon-foreground.png');
  await shot('android-icon-background.svg', 512, 'android-icon-background.png');
  await shot('android-icon-monochrome.svg', 432, 'android-icon-monochrome.png');
  // preview: the logo, plus the adaptive icon under circle and squircle masks
  await p.setViewportSize({ width: 900, height: 320 });
  const ad = out['android-icon-background.svg'].replace('</svg>', '') + out['android-icon-foreground.svg'].replace(/<svg[^>]*>/, '');
  await p.setContent(`<html><body style="margin:0;background:#eceaf3;display:flex;gap:40px;align-items:center;justify-content:center;height:320px;font:14px sans-serif">
    <div style="text-align:center">${out['logo.svg'].replace('width="100" height="100"', 'width="240" height="240"')}<div>logo</div></div>
    <div style="text-align:center"><div style="width:200px;height:200px;border-radius:50%;overflow:hidden">${ad.replace('width="100" height="100"', 'width="300" height="300" style="margin:-50px"')}</div><div>circle launcher</div></div>
    <div style="text-align:center"><div style="width:200px;height:200px;border-radius:30%;overflow:hidden">${ad.replace('width="100" height="100"', 'width="300" height="300" style="margin:-50px"')}</div><div>squircle launcher</div></div>
  </body></html>`);
  await p.screenshot({ path: 'preview.png' });
  await b.close();
})();
