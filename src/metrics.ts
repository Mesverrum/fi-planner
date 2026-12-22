/* Per-window spending metrics, real dollars, from the engine's per-year detail. Reporting only. */
/* eslint-disable @typescript-eslint/no-explicit-any */
const sum = (o: any) => Object.values(o || {}).reduce((a: number, b: any) => a + (+b || 0), 0) as number;
/** Lifestyle spend = core spend + rule extras: no withdrawal rows (mortgage etc.), no gifts. */
export const lifestyleAt = (d: any) => (d?.core || 0) + sum(d?.extras);
/** Length of the "early years" view, clamped to the plan. */
export const earlyOf = (s: any) => Math.max(1, Math.min(Math.round(s?.earlyYears ?? 15) || 1, s?.years || 40));
export type WinM = { spendAvg: number; spendGiftsAvg: number; giftsTotal: number; earlyAvg: number; low: number; lowYear: number; lowAge: number; end: number };
export function winMetrics(w: any, fy: number, startAge: number, early: number): WinM {
  const d: any[] = w.detail || [], n = d.length;
  let s = 0, g = 0, b = 0, bn = 0, low = Infinity, lt = 0;
  for (let t = 0; t < n; t++) {
    const l = lifestyleAt(d[t]); s += l; g += d[t]?.toBuckets || 0;
    if (t < early) { b += l; bn++; }
    if (w.real[t] < low) { low = w.real[t]; lt = t; }
  }
  return { spendAvg: n ? s / n : NaN, spendGiftsAvg: n ? (s + g) / n : NaN, giftsTotal: g, earlyAvg: bn ? b / bn : NaN,
    low, lowYear: fy + lt, lowAge: startAge + lt, end: w.real[w.real.length - 1] };
}
