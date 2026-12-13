/* The advisor's salt rule, as the site runs it (same numbers as src/advisor/engine, FAO Irrigation & Drainage Paper 29).
   One copy for the farm mission. tests/test_mission_parity.py runs this file and the Python engine side by side on
   every reading from 0.1 to 20 mS/cm, for every irrigation method, and fails if they ever differ.
   The mission never writes its own advice: it shows what this returns. */
export const EDGES = [2.7, 4.5, 7.3, 12];          // FAO-29 Table 4, date palm, ECw in dS/m
const ECE_TARGET = 4.0, MAX_ECE = 32;               // FAO-29 Table 4
const CAP_PCT = 30, ROUND_PCT = 5;                  // design parameters (BUILD_SPEC 4.5), not literature
export const bandOf = (ec) => EDGES.reduce((b, e) => (ec >= e ? b + 1 : b), 0);

export function extraWater(ec, method) {
  const highFreq = method === "drip" || method === "bubbler";
  const lr = highFreq ? ec / (2 * MAX_ECE) : ec / (5 * ECE_TARGET - ec);
  const raw = lr < 1 ? (1 / (1 - lr) - 1) * 100 : Infinity;
  const rounded = raw === Infinity ? CAP_PCT + ROUND_PCT : Math.max(ROUND_PCT, Math.round(raw / ROUND_PCT) * ROUND_PCT);
  return { pct: Math.min(rounded, CAP_PCT), capped: rounded > CAP_PCT };
}

/** Same order of rules as advisor.engine.advice.pick for a farm with a fresh reading and no stressed blocks. */
export function advise(ec, method, pools) {
  const band = bandOf(ec);
  if (band >= 4) return { code: "REFER", band, pct: 0 };
  if (band === 0) return { code: "STEADY", band, pct: 0 };
  if (pools) return { code: "DRAIN", band, pct: 0 };
  return { code: "LEACH", band, ...extraWater(ec, method) };
}

/** Minutes per valve after a % change (advisor.engine.field_tests.dose). */
export const doseMinutes = (usual, pct) => Math.max(1, Math.round(usual * (1 + pct / 100)));
