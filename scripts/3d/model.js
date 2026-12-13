/* FAO-29 root-zone model for the explorer. No dependencies; used by ui.js and scene.js.
   Mirrors src/advisor/engine/rootzone.py, which is unit-tested against FAO-29 Table 3 and Table 4.
   - ECe = ECw * X, X from FAO-29 Rev.1 Table 3 (equation 8); 40-30-20-10 uptake; surface irrigation.
   - Salt by depth: FAO-29 Example 2 method; ECe = ECsw / 2 (equation 6).
   - Yield: FAO-29 Table 4 date palm points, linear in between (Maas & Hoffman, equation 10). */
// ---------------- FAO-29 numbers (checked at the source, see data/fao_constants.yaml) ----------------
export const TABLE3 = [ // LF, applied water % of ET, X
  [0.05, 105.3, 3.2], [0.10, 111.1, 2.1], [0.15, 117.6, 1.6], [0.20, 125.0, 1.3],
  [0.25, 133.3, 1.2], [0.30, 142.9, 1.0], [0.40, 166.7, 0.9], [0.50, 200.0, 0.8],
];
export const UPTAKE = [0.4, 0.3, 0.2, 0.1];
const TABLE4 = [[4.0, 100], [6.8, 90], [11, 75], [18, 50], [32, 0]]; // date palm ECe -> yield %

export function model(ecw, row) {
  const [lf, applied, x] = TABLE3[row];
  const d = 1 / (1 - lf);
  const sw = [ecw]; let used = 0;
  for (const u of UPTAKE) { used += u; sw.push(ecw * d / (d - used)); }
  const layers = UPTAKE.map((_, i) => (sw[i] + sw[i + 1]) / 2 / 2); // ECe per quarter
  const ece = ecw * x;
  return { ecw, row, lf, applied, x, ece, layers, drain: sw[4], yieldPct: yieldOf(ece) };
}
export function yieldOf(ece) {
  if (ece <= TABLE4[0][0]) return 100;
  for (let i = 1; i < TABLE4.length; i++) {
    const [e0, y0] = TABLE4[i - 1], [e1, y1] = TABLE4[i];
    if (ece <= e1) return y0 + (y1 - y0) * (ece - e0) / (e1 - e0);
  }
  return 0;
}


// ---------------- what the advisor would send (mirrors src/advisor/engine/salinity.py) ----------------
// Surface irrigation, as in the model above: LR = ECw / (5 * 4.0 - ECw) (FAO-29), extra water = 1/(1-LR) - 1,
// rounded to 5 % and capped at 30 % (design parameters, BUILD_SPEC 4.5, not literature).
// Below 2.7 dS/m the advisor sends no extra water for salt; at 12 dS/m or more it sends "get expert help".
export const BAND_EDGES = [2.7, 4.5, 7.3, 12];
const ECE_TARGET = 4.0, ROUND = 5, CAP = 30;
export function advisorWater(ecw) {
  const band = BAND_EDGES.filter((e) => ecw >= e).length;
  if (band >= 4) return { band, refer: true, pct: CAP, capped: true, row: rowFor(CAP) };
  if (band === 0) return { band, refer: false, pct: 0, capped: false, row: 0 };
  const denom = 5 * ECE_TARGET - ecw;
  const lr = denom > 0 ? ecw / denom : 1;
  // No amount of water reaches the target when LR >= 1: the engine then caps (it never goes negative).
  const raw = lr < 1 ? (1 / (1 - lr) - 1) * 100 : Infinity;
  const rounded = raw === Infinity ? CAP + ROUND : Math.max(ROUND, Math.round(raw / ROUND) * ROUND);
  const pct = Math.min(rounded, CAP);
  return { band, refer: false, pct, capped: rounded > CAP, row: rowFor(pct) };
}
// The model only knows the FAO-29 Table 3 steps: use the largest step that is not more water than advised.
function rowFor(pct) {
  let r = 0;
  TABLE3.forEach(([, applied], i) => { if (applied - 100 <= pct + 0.5) r = i; });
  return r;
}
