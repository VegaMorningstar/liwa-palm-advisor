import { chromium } from "playwright";
const out = process.argv[2];
const L = { en: ["Thank you!", "'SF Pro Rounded', 'SF Compact Rounded', system-ui", "ltr"],
            ar: ["شكراً!", "'SF Arabic Rounded', 'SF Arabic', 'Geeza Pro'", "rtl"],
            hi: ["धन्यवाद!", "'Kohinoor Devanagari', 'Devanagari Sangam MN'", "ltr"],
            ur: ["شکریہ!", "'Noto Nastaliq Urdu', 'SF Arabic Rounded'", "rtl"],
            bn: ["ধন্যবাদ!", "'Kohinoor Bangla', 'Nirmala UI'", "ltr"],
            ml: ["നന്ദി!", "'Malayalam Sangam MN', 'Nirmala UI'", "ltr"],
            ps: ["مننه!", "'SF Arabic', 'Segoe UI'", "rtl"],
            fil: ["Salamat!", "'SF Pro Rounded', 'Segoe UI'", "ltr"],
            ta: ["நன்றி!", "'Tamil Sangam MN', 'Nirmala UI'", "ltr"],
            te: ["ధన్యవాదాలు!", "'Telugu Sangam MN', 'Nirmala UI'", "ltr"],
            ne: ["धन्यवाद!", "'Kohinoor Devanagari', 'Nirmala UI'", "ltr"] };
const only = process.argv.slice(3);      // language codes to draw; none = all
const b = await chromium.launch({ channel: "chrome" });
const p = await b.newPage({ viewport: { width: 900, height: 300 }, deviceScaleFactor: 1 });
for (const [l, [t, font, dir]] of Object.entries(L)) {
  if (only.length && !only.includes(l)) continue;
  await p.setContent(`<html><body style="margin:0;background:transparent"><div id=t dir=${dir} style="display:inline-block;padding:${l === "ur" ? "90px 40px 110px" : l === "ar" ? "50px 40px 40px" : "10px 40px 26px"};
    font:800 ${l === "ur" ? 104 : 132}px ${font};color:#fff;-webkit-text-stroke:14px #8E2A1E;paint-order:stroke fill;
    text-shadow:0 10px 0 #5c1a12;line-height:1.35;white-space:nowrap">${t}</div></body></html>`);
  await p.evaluate(() => document.fonts.ready);
  await p.locator("#t").screenshot({ path: `${out}/thanks_${l}.png`, omitBackground: true });
}
await b.close();
