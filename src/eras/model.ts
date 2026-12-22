/* Eras like today: live market inputs, similarity to past Januaries and bridge outcomes. Pure functions. */
/* eslint-disable @typescript-eslint/no-explicit-any */

export type HistRow = { year: number; cape: number; ecy: number; gs10: number; gs10c: number; infl: number; inflc: number; ret5: number };
export type CapeRef = { ref_month: string; cape: number; sp500_price: number; excess_cape_yield: number; gs10_pct: number; dividend_yield: number; dividend_month: string; source: string; built: string };
export type Series = Map<string, number>; // 'YYYY-MM' -> value

// Minimal CSV parser with quoted fields.
export function parseCsv(txt: string): Record<string, string>[] {
  const rows: string[][] = [];
  let cur: string[] = [], f = '', q = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) { if (c === '"') { if (txt[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { cur.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; cur.push(f); f = ''; if (cur.some(x => x !== '')) rows.push(cur); cur = []; }
    else f += c;
  }
  if (f !== '' || cur.length) { cur.push(f); rows.push(cur); }
  const [h, ...b] = rows;
  return b.map(r => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])));
}

// SDK DataFrame -> array of row objects.
export function frameRows(frame: any): Record<string, any>[] {
  const fields = frame?.fields || [];
  const vals = fields.map((f: any) => Array.from(f.values?.toArray ? f.values.toArray() : f.values || []));
  const n = vals[0]?.length || 0;
  return Array.from({ length: n }, (_, i) => Object.fromEntries(fields.map((f: any, k: number) => [f.name, vals[k][i]])));
}

const num = (v: any) => (v === null || v === undefined || v === '' || v === '.' ? NaN : +v);

export function toHistory(rows: Record<string, any>[]): HistRow[] {
  return rows.map(r => ({ year: num(r.year), cape: num(r.cape), ecy: num(r.excess_cape_yield), gs10: num(r.gs10_pct), gs10c: num(r.gs10_change_3y_pts), infl: num(r.inflation_yoy), inflc: num(r.inflation_change_3y), ret5: num(r.real_total_return_prior_5y) }))
    .filter(r => isFinite(r.year) && isFinite(r.cape)).sort((a, b) => a.year - b.year);
}
export function toCapeRef(r: Record<string, any> | undefined): CapeRef | null {
  if (!r || !isFinite(num(r.cape))) return null;
  return { ref_month: String(r.ref_month), cape: num(r.cape), sp500_price: num(r.sp500_price), excess_cape_yield: num(r.excess_cape_yield), gs10_pct: num(r.gs10_pct), dividend_yield: num(r.dividend_yield), dividend_month: String(r.dividend_month || ''), source: String(r.source || ''), built: String(r.built || '') };
}

// Daily or monthly FRED rows -> monthly mean (skips missing values).
export function monthly(rows: Record<string, any>[]): { m: Series; lastDate: string } {
  const acc = new Map<string, [number, number]>();
  let lastDate = '';
  rows.forEach(r => {
    const d = String(r.date || ''), v = num(r.value);
    if (d.length < 7 || !isFinite(v)) return;
    const k = d.slice(0, 7);
    const a = acc.get(k) || [0, 0]; a[0] += v; a[1]++; acc.set(k, a);
    if (d > lastDate) lastDate = d;
  });
  const m: Series = new Map();
  [...acc.keys()].sort().forEach(k => { const a = acc.get(k)!; m.set(k, a[0] / a[1]); });
  return { m, lastDate };
}
export const lastKey = (s: Series) => { let k = ''; s.forEach((_, x) => { if (x > k) k = x; }); return k; };
export function addMonths(k: string, d: number): string {
  const y = +k.slice(0, 4), mo = +k.slice(5, 7) - 1 + d;
  const yy = y + Math.floor(mo / 12), mm = ((mo % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, '0')}`;
}
export const monthsBetween = (a: string, b: string) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));

export type InputKey = 'cape' | 'ecy' | 'gs10' | 'gs10c' | 'infl' | 'inflc' | 'ret5';
export type Input = { key: InputKey; label: string; value: number; asOf: string; source: string; live: boolean; fallback?: string; note?: string };
export const INPUT_META: Record<InputKey, { label: string; unit: 'x' | 'pct' | 'pts' | 'pctpts'; scale: number }> = {
  cape: { label: 'CAPE', unit: 'x', scale: 1 },
  ecy: { label: 'Excess CAPE yield', unit: 'pct', scale: 100 },
  gs10: { label: '10-year yield', unit: 'pct', scale: 1 },
  gs10c: { label: '10y 3-year change', unit: 'pts', scale: 1 },
  infl: { label: 'Inflation y/y', unit: 'pct', scale: 100 },
  inflc: { label: 'Inflation 3-year change', unit: 'pctpts', scale: 100 },
  ret5: { label: 'Prior 5y real total return', unit: 'pct', scale: 100 },
};
export const KEYS: InputKey[] = ['cape', 'ecy', 'gs10', 'gs10c', 'infl', 'inflc', 'ret5'];

export type Live = { sp: Series | null; spLast: string; gs10: Series | null; dgs10Last: { date: string; value: number } | null; cpi: Series | null };

/** Today's inputs from live FRED + reference row, falling back to capeRef / last history row per input. */
export function computeToday(ref: CapeRef, last: HistRow, L: Live, refLabel: string): { inputs: Record<InputKey, Input>; extra: Record<string, any> } {
  const H = `history ${last.year} January (Shiller)`;
  const extra: Record<string, any> = {};
  const fb = (key: InputKey, value: number, src: string, why: string): Input => ({ key, label: INPUT_META[key].label, value, asOf: key === 'cape' || key === 'ecy' || key === 'gs10' ? ref.ref_month : `${last.year}-01`, source: src, live: false, fallback: why });
  const cpi = L.cpi, sp = L.sp, gs = L.gs10;
  const cpiLast = cpi ? lastKey(cpi) : '';
  const spNowK = sp ? lastKey(sp) : '';
  const spNow = spNowK ? sp!.get(spNowK)! : NaN;
  extra.sp500 = { month: spNowK, monthMean: spNow, lastDaily: L.spLast };
  extra.cpiLatest = { month: cpiLast, value: cpiLast ? cpi!.get(cpiLast) : NaN };

  // CAPE_live
  let cape: Input;
  if (isFinite(spNow) && isFinite(ref.sp500_price)) {
    const a = cpi?.get(ref.ref_month), b = cpiLast ? cpi!.get(cpiLast) : undefined;
    const ratioOk = a != null && b != null && isFinite(a) && isFinite(b);
    const cr = ratioOk ? a! / b! : 1;
    extra.capeCpiRatio = cr;
    cape = { key: 'cape', label: 'CAPE', value: ref.cape * (spNow / ref.sp500_price) * cr, asOf: spNowK, live: true,
      source: `${refLabel} × FRED SP500 ${spNowK} mean / ref price × CPI ratio`, note: ratioOk ? `CPI ${ref.ref_month}/${cpiLast} = ${cr.toFixed(4)}` : `CPI ratio 1 (no CPI for ${!a ? ref.ref_month : cpiLast})` };
  } else cape = fb('cape', ref.cape, refLabel, 'SP500 live query unavailable');

  // GS10
  const gK = gs ? lastKey(gs) : '';
  const g = gK ? gs!.get(gK)! : NaN;
  const gs10: Input = isFinite(g)
    ? { key: 'gs10', label: '10-year yield', value: g, asOf: gK, live: true, source: 'FRED GS10 monthly', note: L.dgs10Last ? `DGS10 ${L.dgs10Last.value.toFixed(2)} on ${L.dgs10Last.date}` : 'DGS10 unavailable' }
    : fb('gs10', ref.gs10_pct, refLabel, 'GS10 live query unavailable');
  const g36 = gK ? gs!.get(addMonths(gK, -36)) : undefined;
  const gs10c: Input = isFinite(g) && g36 != null && isFinite(g36)
    ? { key: 'gs10c', label: INPUT_META.gs10c.label, value: g - g36, asOf: gK, live: true, source: `FRED GS10 ${gK} minus ${addMonths(gK, -36)}` }
    : fb('gs10c', last.gs10c, H, 'GS10 36 months earlier unavailable');

  // Inflation: latest month with a value 12 months earlier.
  const yoy = (k: string) => { const a = cpi?.get(k), b = cpi?.get(addMonths(k, -12)); return a != null && b != null ? a / b - 1 : NaN; };
  let iK = '';
  if (cpi) { const ks = [...cpi.keys()].sort().reverse(); iK = ks.find(k => isFinite(yoy(k))) || ''; }
  const iv = iK ? yoy(iK) : NaN;
  const infl: Input = isFinite(iv)
    ? { key: 'infl', label: INPUT_META.infl.label, value: iv, asOf: iK, live: true, source: `FRED CPIAUCSL ${iK} / ${addMonths(iK, -12)}`, note: iK !== cpiLast ? `latest CPI ${cpiLast} has no value 12 months earlier` : undefined }
    : fb('infl', last.infl, H, 'CPI live query unavailable');
  const iv36 = iK ? yoy(addMonths(iK, -36)) : NaN;
  const inflc: Input = isFinite(iv) && isFinite(iv36)
    ? { key: 'inflc', label: INPUT_META.inflc.label, value: iv - iv36, asOf: iK, live: true, source: `CPI y/y ${iK} minus y/y ${addMonths(iK, -36)}` }
    : fb('inflc', last.inflc, H, 'CPI y/y 36 months earlier unavailable');

  // Excess CAPE yield = 1/CAPE - (GS10/100 - 10y annualized CPI inflation)
  let i10 = NaN, i10K = '';
  if (cpi) { const ks = [...cpi.keys()].sort().reverse(); i10K = ks.find(k => cpi.get(addMonths(k, -120)) != null) || ''; if (i10K) i10 = Math.pow(cpi.get(i10K)! / cpi.get(addMonths(i10K, -120))!, 0.1) - 1; }
  extra.inflation10y = { month: i10K, value: i10 };
  const ecy: Input = isFinite(cape.value) && isFinite(gs10.value) && isFinite(i10) && (cape.live || gs10.live)
    ? { key: 'ecy', label: INPUT_META.ecy.label, value: 1 / cape.value - (gs10.value / 100 - i10), asOf: [cape.asOf, gs10.asOf].sort().reverse()[0], live: true, source: `1/CAPE − (GS10 − CPI ${i10K} 10y annualized ${(100 * i10).toFixed(2)}%)` }
    : fb('ecy', ref.excess_cape_yield, refLabel, 'live CAPE/GS10/CPI unavailable');

  // Prior 5y real total return
  const cpiAt = (k: string) => { if (!cpi) return NaN; let x = k; for (let i = 0; i < 6; i++) { const v = cpi.get(x); if (v != null) return v; x = addMonths(x, -1); } return NaN; };
  const sp60 = spNowK ? sp!.get(addMonths(spNowK, -60)) : undefined;
  const defl = spNowK ? cpiAt(spNowK) / cpiAt(addMonths(spNowK, -60)) : NaN;
  const r5 = isFinite(spNow) && sp60 != null && isFinite(defl) && isFinite(ref.dividend_yield) ? Math.pow(spNow / sp60 / defl, 0.2) - 1 + ref.dividend_yield : NaN;
  const ret5: Input = isFinite(r5)
    ? { key: 'ret5', label: INPUT_META.ret5.label, value: r5, asOf: spNowK, live: true, source: `FRED SP500 ${spNowK}/${addMonths(spNowK, -60)} means ÷ CPI + div yield ${(100 * ref.dividend_yield).toFixed(2)}% (${ref.dividend_month})` }
    : fb('ret5', last.ret5, H, 'SP500 60 months earlier or CPI unavailable');

  return { inputs: { cape, ecy, gs10, gs10c, infl, inflc, ret5 }, extra };
}

export const GROUPS = ['valuation', 'rates', 'inflation', 'momentum'] as const;
export type Group = typeof GROUPS[number];
export const GROUP_FEATS: Record<Group, number[]> = { valuation: [0, 1], rates: [2, 3], inflation: [4, 5], momentum: [6] };
export const DEFAULT_W: Record<Group, number> = { valuation: 0.30, rates: 0.25, inflation: 0.25, momentum: 0.20 };

const feat = (h: { cape: number; ecy: number; gs10: number; gs10c: number; infl: number; inflc: number; ret5: number }) => [Math.log(h.cape), h.ecy, h.gs10, h.gs10c, h.infl, h.inflc, h.ret5];

export type Sim = { year: number; overall: number; g: Record<Group, number>; d: Record<Group, number> };
export function similarity(hist: HistRow[], today: Record<InputKey, number>, w: Record<Group, number>, sharp: number): Sim[] {
  const X = hist.map(feat), T = feat(today as any), n = X.length;
  const mu = T.map((_, k) => X.reduce((a, x) => a + x[k], 0) / n);
  const sd = T.map((_, k) => Math.sqrt(X.reduce((a, x) => a + (x[k] - mu[k]) ** 2, 0) / n) || 1);
  return hist.map((h, i) => {
    const z = X[i].map((v, k) => (v - T[k]) / sd[k]);
    const d = {} as Record<Group, number>, g = {} as Record<Group, number>;
    let tot = 0;
    GROUPS.forEach(G => { const f = GROUP_FEATS[G]; d[G] = sharp * f.reduce((a, k) => a + z[k] ** 2, 0) / f.length; g[G] = 100 * Math.exp(-d[G] / 2); tot += (w[G] || 0) * d[G]; });
    return { year: h.year, overall: 100 * Math.exp(-tot / 2), g, d };
  });
}

/** Weighted percentile: sorted values, cumulative weight at each value's midpoint, linear interpolation. */
export function wpct(vals: number[], ws: number[], p: number): number {
  const a = vals.map((v, i) => [v, ws[i]] as [number, number]).filter(x => isFinite(x[0]) && x[1] > 0).sort((x, y) => x[0] - y[0]);
  if (!a.length) return NaN;
  const W = a.reduce((s, x) => s + x[1], 0);
  let c = 0;
  const pos = a.map(x => { const m = (c + x[1] / 2) / W; c += x[1]; return m; });
  if (p <= pos[0]) return a[0][0];
  if (p >= pos[pos.length - 1]) return a[a.length - 1][0];
  for (let i = 1; i < a.length; i++) if (pos[i] >= p) { const f = (p - pos[i - 1]) / (pos[i] - pos[i - 1]); return a[i - 1][0] + f * (a[i][0] - a[i - 1][0]); }
  return a[a.length - 1][0];
}
export const neff = (ws: number[]) => { const s = ws.reduce((a, b) => a + b, 0), s2 = ws.reduce((a, b) => a + b * b, 0); return s2 ? (s * s) / s2 : 0; };

export function wdistro(vals: number[], ws: number[]) {
  const W = ws.reduce((a, b, i) => a + (isFinite(vals[i]) ? b : 0), 0);
  const fin = vals.filter((v, i) => isFinite(v) && ws[i] > 0);
  return { min: Math.min(...fin), p10: wpct(vals, ws, 0.1), p25: wpct(vals, ws, 0.25), p50: wpct(vals, ws, 0.5), p75: wpct(vals, ws, 0.75), p90: wpct(vals, ws, 0.9), max: Math.max(...fin),
    mean: W ? vals.reduce((a, v, i) => a + (isFinite(v) ? v * ws[i] : 0), 0) / W : NaN };
}

export type Outcome = { start: number; workYrs: number; low: number; lowYear: number; bridgeSpend: number; pot: number; potYear: number };
export type Summary = { label: string; n: number; neff: number; shareWork: number; avgWork: number; spendP10: number; spendP50: number; lowP10: number; lowMin: number; lowMinStart: number | null; potP10: number; potP50: number };
export function summarize(label: string, os: Outcome[], ws: number[]): Summary {
  const W = ws.reduce((a, b) => a + b, 0);
  let lowMin = Infinity, lowMinStart: number | null = null;
  os.forEach((o, i) => { if (ws[i] > 0 && o.low < lowMin) { lowMin = o.low; lowMinStart = o.start; } });
  return { label, n: os.filter((_, i) => ws[i] > 0).length, neff: neff(ws),
    shareWork: W ? os.reduce((a, o, i) => a + (o.workYrs > 0 ? ws[i] : 0), 0) / W : NaN,
    avgWork: W ? os.reduce((a, o, i) => a + o.workYrs * ws[i], 0) / W : NaN,
    spendP10: wpct(os.map(o => o.bridgeSpend), ws, 0.1), spendP50: wpct(os.map(o => o.bridgeSpend), ws, 0.5),
    lowP10: wpct(os.map(o => o.low), ws, 0.1), lowMin, lowMinStart,
    potP10: wpct(os.map(o => o.pot), ws, 0.1), potP50: wpct(os.map(o => o.pot), ws, 0.5) };
}
