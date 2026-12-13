/* The night-sky moon on the home page shows the real moon, as it looks from Liwa at the moment the page opens.
   No data is fetched: it is a low-precision astronomical calculation (Astronomical Almanac, about 0.3 degrees),
   so it also works offline. Three things are computed:
     k     the lit fraction of the disc (from the Sun-Moon elongation)
     waxing which side is lit and which way the phase grows
     tilt  where the bright edge points on the sky, measured from straight up (zenith), using the Moon's and Sun's
           places on the sky and Liwa's latitude. At 23 degrees north a crescent often looks like a bowl, not a side
           crescent, and this is why.
   Exports moonState(date, latDeg, lonDeg); tests/test_moon.py checks it against known new and full moons. */
const RAD = Math.PI / 180, DEG = 180 / Math.PI;
const norm = (d) => ((d % 360) + 360) % 360;
export const LIWA = { lat: 23.13, lon: 53.77 };

export function moonState(date = new Date(), lat = LIWA.lat, lon = LIWA.lon) {
  const jd = date.getTime() / 864e5 + 2440587.5, T = (jd - 2451545.0) / 36525, eps = (23.439 - 0.013 * T) * RAD;
  // Sun
  const L = 280.460 + 36000.770 * T, g = (357.528 + 35999.050 * T) * RAD;
  const ls = norm(L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g));
  // Moon (ecliptic longitude and latitude)
  const s = (a, b) => Math.sin((a + b * T) * RAD);
  const lm = norm(218.32 + 481267.881 * T + 6.29 * s(135.0, 477198.87) - 1.27 * s(259.3, -413335.36) + 0.66 * s(235.7, 890534.22)
    + 0.21 * s(269.9, 954397.74) - 0.19 * s(357.5, 35999.05) - 0.11 * s(186.5, 966404.03));
  const bm = 5.13 * s(93.3, 483202.02) + 0.28 * s(228.2, 960400.89) - 0.28 * s(318.3, 6003.15) - 0.17 * s(217.6, -407332.21);
  const D = norm(lm - ls);                                   // 0 new, 90 first quarter, 180 full, 270 last quarter
  const k = (1 - Math.cos(bm * RAD) * Math.cos(D * RAD)) / 2;
  // equatorial places
  const eq = (lon_, lat_) => {
    const l = lon_ * RAD, b = lat_ * RAD;
    return [Math.atan2(Math.sin(l) * Math.cos(eps) - Math.tan(b) * Math.sin(eps), Math.cos(l)),
      Math.asin(Math.sin(b) * Math.cos(eps) + Math.cos(b) * Math.sin(eps) * Math.sin(l))];
  };
  const [as, ds] = eq(ls, 0), [am, dm] = eq(lm, bm);
  // position angle of the bright limb, from celestial north towards east
  const chi = Math.atan2(Math.cos(ds) * Math.sin(as - am), Math.sin(ds) * Math.cos(dm) - Math.cos(ds) * Math.sin(dm) * Math.cos(as - am));
  // parallactic angle: where the zenith is, from celestial north
  const gmst = norm(280.46061837 + 360.98564736629 * (jd - 2451545.0));
  const H = (gmst + lon) * RAD - am, phi = lat * RAD;
  const q = Math.atan2(Math.sin(H), Math.tan(phi) * Math.cos(dm) - Math.sin(dm) * Math.cos(H));
  // clockwise angle on the screen from straight up to the bright edge (north up, east to the left on the sky)
  const brightCW = norm((q - chi) * DEG);
  return { k, D, waxing: D < 180, brightCW, ageDays: (D / 360) * 29.530588853 };
}

/** The lit part of a disc of radius r, lit on the right-hand side (rotate it into place afterwards). */
export function litPath(k, r) {
  const rx = Math.abs(1 - 2 * k) * r;
  return `M0 ${-r}A${r} ${r} 0 0 1 0 ${r}A${rx.toFixed(2)} ${r} 0 0 ${k < 0.5 ? 0 : 1} 0 ${-r}Z`;
}
export const phaseIndex = (D) => Math.floor(((D + 22.5) % 360) / 45);   // 0 new, 1 waxing crescent ... 7 waning crescent

function paint() {
  const g = document.querySelector(".hero-art .moon-phase");
  if (!g) return;
  const m = moonState();
  g.querySelector(".moon-lit").setAttribute("d", litPath(m.k, 46));
  // the lit path is drawn lit-on-the-right (90 degrees clockwise from up); turn it to the real bright edge
  g.querySelector(".moon-lit").setAttribute("transform", `rotate(${(m.brightCW - 90).toFixed(1)})`);
  let names = [];
  try { names = JSON.parse(document.getElementById("strings").textContent).js.ui.moon_names || []; } catch (_) {}
  const tpl = (() => { try { return JSON.parse(document.getElementById("strings").textContent).js.ui.moon; } catch (_) { return ""; } })();
  if (names.length && tpl) {
    document.documentElement.dataset.moon = tpl.replace("{phase}", names[phaseIndex(m.D)]).replace("{pct}", String(Math.round(m.k * 100)));
  }
}
if (typeof document !== "undefined") paint();
