/* The example scenario every new viewer starts from. All numbers are made up: edit them on the page, not here. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export type PreWork = { on: boolean; asOf: string; stop: string; saveMo: number; spendMo: number; growth: number };
export type Scenario = { settings: any; rules: any[] };

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
export const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
export const NEXT_YEAR = now.getFullYear() + 1;

const row = (id: string, label: string, amount: number, start: number, years: number, forever: boolean, inflated: boolean, disabled = false) =>
  ({ id, label, amount, start, years, forever, inflated, delay: false, disabled });

export const PREWORK_DEFAULT: PreWork = { on: false, asOf: TODAY, stop: `${NEXT_YEAR}-12-31`, saveMo: 2000, spendMo: 3500, growth: 0 };
export const RUNWAY_DEFAULT = { on: false, cash: 80000, months: 24, hold: 40000, floor: 30000, earn: 'cash', refill: 'up' };

export const EXAMPLE: Scenario = {
  settings: {
    years: 40,
    loop: false,
    initial: 1000000,
    startAge: 50,
    firstCalendarYear: NEXT_YEAR,
    earlyYears: 15,
    strategy: { name: 'constant', baseRate: 3, extrasRate: 40, constantRate: 4, percentRate: 4, annuityRate: 3, minOn: false, min: 30000, maxOn: false, max: 80000 },
    allocation: { start: [0.75, 0.2, 0.05], end: [0.75, 0.2, 0.05], glideOn: false, glide: 'linear', rebalance: true, rebalanceEvery: 1, fees: [0.0005, 0.0005, 0], cashGrowth: 1.5 },
    incomes: [row('i-ss', 'Social Security (example)', 20000, 17, 1, true, true)],
    withdrawals: [row('w-mortgage', 'Mortgage payment (example)', 12000, 0, 10, false, false, true)],
    runway: RUNWAY_DEFAULT,
    prework: PREWORK_DEFAULT,
  },
  rules: [
    { id: 'cut-low', label: 'Portfolio under 60% of start: spend 10% less', enabled: true,
      when: [{ metric: 'portfolioPct', op: '<', value: 60 }], action: { type: 'addPct', pct: -10 } },
    { id: 'part-time', label: 'Portfolio under 40% of start, before 70: part-time work, $12k a year', enabled: false,
      when: [{ metric: 'portfolioPct', op: '<', value: 40 }, { metric: 'age', op: '<', value: 70 }], action: { type: 'income', amount: 12000 } },
    { id: 'gifts', label: 'Portfolio over 200% of start: give away $20k a year', enabled: false,
      when: [{ metric: 'portfolioPct', op: '>', value: 200 }], action: { type: 'extra', amount: 20000, from: 'invested', bucket: 'gifts' } },
  ],
};

const obj = (x: any) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const list = (x: any) => (Array.isArray(x) ? x.filter(v => v && typeof v === 'object') : []);
const num = (v: any) => typeof v === 'number' && Number.isFinite(v);
/** Defaults overlaid with the saved values whose type matches; anything else falls back to the default. */
const typed = (d: any, x: any) => {
  const out = { ...d };
  Object.entries(obj(x)).forEach(([k, v]) => { if (!(k in d) || (typeof v === typeof d[k] && Array.isArray(v) === Array.isArray(d[k]) && v !== null && (typeof v !== 'number' || num(v)))) out[k] = v; });
  return out;
};
const three = (x: any, d: number[]) => (Array.isArray(x) && x.length === 3 && x.every(num) ? x : d);
const rows = (x: any, p: string) => list(x).map((r, i) => typed(row(`${p}-${i}`, 'unnamed', 0, 0, 1, false, true), r));
const maybeYear = (v: any) => (num(v) ? v : null);
/** Repair a saved or imported scenario, so a partial or damaged file cannot break the page. */
export function normalize(x: any): Scenario {
  const s = obj(x?.settings), d = EXAMPLE.settings, base = typed(d, s), al = typed(d.allocation, s.allocation);
  return JSON.parse(JSON.stringify({
    settings: {
      ...base,
      years: Math.max(1, Math.round(base.years)),
      startYearMin: maybeYear(s.startYearMin), startYearMax: maybeYear(s.startYearMax),
      strategy: typed(d.strategy, s.strategy),
      allocation: { ...al, start: three(al.start, d.allocation.start), end: three(al.end, d.allocation.end), fees: three(al.fees, d.allocation.fees) },
      runway: typed(RUNWAY_DEFAULT, s.runway),
      prework: typed(PREWORK_DEFAULT, s.prework),
      incomes: rows(s.incomes, 'i'), withdrawals: rows(s.withdrawals, 'w'),
    },
    rules: list(x?.rules).map((r, i) => {
      const q = typed({ id: `rule-${i}`, label: 'unnamed rule', enabled: true }, r), act = obj(r.action);
      return { ...q, when: list(r.when), action: typeof act.type === 'string' ? act : { type: 'add', amount: 0 } };
    }),
  }));
}

/** Fixed scenario behind the footer's engine check. Independent of anything the viewer types. */
export const SELF_CHECK: Scenario = {
  settings: { years: 30, loop: false, initial: 1000000, startAge: 60,
    strategy: { ...EXAMPLE.settings.strategy }, allocation: { ...EXAMPLE.settings.allocation, start: [0.75, 0.25, 0], end: [0.75, 0.25, 0], fees: [0, 0, 0] },
    incomes: [], withdrawals: [], runway: { on: false } },
  rules: [],
};

/* Before you retire: savings between today and the first withdrawal. */
/** Month-ends strictly after `from`, through `to` (both YYYY-MM-DD). */
export function monthEnds(from: string, to: string): number {
  let n = 0;
  for (let y = +from.slice(0, 4), m = +from.slice(5, 7); ; ) {
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    if (end > to || n > 1200) return n;
    if (end > from) n++;
    if (++m > 12) { m = 1; y++; }
  }
}

export function preworkEffect(initial: number, pw: PreWork, stopIn: string) {
  const stop = stopIn < pw.asOf ? pw.asOf : stopIn;
  const stopYear = +stop.slice(0, 4);
  const workM = monthEnds(pw.asOf, stop), gapM = monthEnds(stop, `${stopYear}-12-31`);
  const g = Math.pow(1 + (pw.growth || 0) / 100, 1 / 12);
  let pot = initial;
  for (let i = 0; i < workM; i++) pot = pot * g + pw.saveMo;
  for (let i = 0; i < gapM; i++) pot = pot * g - pw.spendMo;
  const saved = workM * pw.saveMo, spent = gapM * pw.spendMo;
  return { stop, workM, gapM, saved, spent, growth: pot - initial - saved + spent, pot: Math.max(0, pot), drawYear: stopYear + 1 };
}

export function applyPrework(settings: any, stop?: string) {
  const pw: PreWork = { ...PREWORK_DEFAULT, ...(settings.prework || {}) };
  if (!pw.on) return settings;
  const e = preworkEffect(settings.initial, pw, stop ?? pw.stop);
  return { ...settings, initial: e.pot, firstCalendarYear: e.drawYear, startAge: settings.startAge + e.drawYear - (settings.firstCalendarYear ?? NEXT_YEAR) };
}
