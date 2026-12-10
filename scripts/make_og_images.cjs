/* Render the link-preview images (Open Graph / Twitter), one per language:
   site/assets/og/og-{en,hi,ar,ur}.png, 1200x630.

   Needs Playwright and Google Chrome, and the site served locally:
     cd site && python3 -m http.server 8765
     npm i playwright        (anywhere; set NODE_PATH to its node_modules)
     node scripts/make_og_images.cjs
   Text comes from site/i18n/*.json (meta.title, meta.tagline). */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const BASE = process.env.SITE_URL || "http://127.0.0.1:8765/";
const LANGS = { en: "ltr", hi: "ltr", ar: "rtl", ur: "rtl" };
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function card(lang, dir, t) {
  return `<!DOCTYPE html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8">
<link rel="stylesheet" href="assets/style.css">
<style>
  html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
  body { background: linear-gradient(180deg, #F7D9B0 0%, #FCEFDC 55%, #FCF7EE 100%); position: relative; }
  .dunes { position: absolute; inset: auto 0 0 0; height: 260px; }
  .box { position: absolute; inset-inline-start: 80px; top: 92px; width: 760px; }
  .eyebrow { margin: 0 0 18px; font-size: 26px; }
  h1 { font-size: 76px; line-height: 1.1; margin: 0 0 22px; color: var(--sadu-black); }
  :lang(ur) h1, :lang(ar) h1, :lang(hi) h1 { line-height: 1.5; font-size: 68px; }
  p.tag { font: 500 34px/1.45 var(--sans); color: var(--ink-soft); margin: 0; }
  /* Nastaliq is tall and slanted: more space between lines, or letters collide. */
  :lang(ur) .box { top: 70px; }
  :lang(ur) .eyebrow { font-size: 24px; line-height: 2.4; margin-bottom: 10px; }
  :lang(ur) h1 { font-size: 60px; line-height: 2.2; margin-bottom: 10px; }
  :lang(ur) p.tag { line-height: 2.4; font-size: 28px; }
  .palm { position: absolute; inset-inline-end: 110px; bottom: 70px; width: 190px; height: 304px; fill: var(--palm); }
  .palm.small { inset-inline-end: 300px; bottom: 90px; width: 110px; height: 176px; opacity: .75; }
  .sadu { position: absolute; inset: auto 0 0 0; }
  .dates { fill: #8A4A1F; }
</style></head><body>
<svg width="0" height="0" style="position:absolute"><symbol id="p" viewBox="0 0 100 160">
<path d="M51 160 C53 120 48 85 53 50 L57 50 C53 85 58 120 57 160 Z"/><path d="M54 48 C36 38 14 42 0 60 C16 48 34 46 54 52 Z"/>
<path d="M54 48 C40 28 22 20 8 22 C24 28 38 36 54 50 Z"/><path d="M54 48 C50 28 40 12 30 4 C40 16 48 30 55 48 Z"/>
<path d="M54 48 C60 26 72 12 84 8 C72 20 62 32 56 50 Z"/><path d="M55 48 C72 32 90 30 100 40 C86 36 72 40 56 52 Z"/>
<path d="M55 50 C74 44 92 52 98 70 C86 58 72 54 56 54 Z"/><path d="M53 50 C40 52 26 64 20 80 C30 66 42 58 54 54 Z"/>
<circle cx="50" cy="58" r="3" class="dates"/><circle cx="56" cy="60" r="3" class="dates"/><circle cx="53" cy="64" r="3" class="dates"/></symbol></svg>
<svg class="dunes" viewBox="0 0 1200 260" preserveAspectRatio="none" aria-hidden="true">
  <path d="M0 120 C200 60 380 70 560 120 S900 190 1200 100 V260 H0Z" fill="#EBC28E"/>
  <path d="M0 190 C240 140 460 150 700 190 S1000 230 1200 180 V260 H0Z" fill="#D9A46A"/>
</svg>
<svg class="palm small" aria-hidden="true"><use href="#p"/></svg>
<svg class="palm" aria-hidden="true"><use href="#p"/></svg>
<div class="box">
  <p class="eyebrow">${esc(t.hero.eyebrow)}</p>
  <h1>${esc(t.meta.title)}</h1>
  <p class="tag">${esc(t.meta.tagline)}</p>
</div>
<div class="sadu" role="presentation"></div>
</body></html>`;
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto(BASE);
  fs.mkdirSync(path.join(ROOT, "site/assets/og"), { recursive: true });
  for (const [lang, dir] of Object.entries(LANGS)) {
    const t = JSON.parse(fs.readFileSync(path.join(ROOT, `site/i18n/${lang}.json`), "utf8"));
    await page.setContent(card(lang, dir, t), { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const out = path.join(ROOT, `site/assets/og/og-${lang}.png`);
    await page.screenshot({ path: out });
    console.log("wrote", path.relative(ROOT, out));
  }
  await browser.close();
})();
