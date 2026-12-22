import { Fragment, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { grafana } from '@grafana/pages';
import { CUR_KEY, parseRead, readStored, writeStored } from './storage';
import { FIEngine, clone, embeddedCsv, pct, usd1, usd100 } from './fi';
import { EXAMPLE, NEXT_YEAR, PREWORK_DEFAULT, PreWork, SELF_CHECK, Scenario, applyPrework, normalize, preworkEffect } from './defaults';
import { BandChart } from './BandChart';
import { MarketChart } from './MarketChart';
import { Cat, StackChart, categories, colorOf, incomeCats, spendCats, totalAt } from './Detail';
import { Knobs, RulesEditor } from './Editors';
import { ErasSection, useEras } from './eras/Eras';
import { neff, wdistro, wpct } from './eras/model';
import { earlyOf, winMetrics } from './metrics';
import { PreWorkPanel } from './Prework';
import './fi.css';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SLOTS_KEY = 'fi-planner-slots';
const UI_KEY = 'fi-planner-ui';
const READ_FAIL_MSG = 'could not read your saved settings: changes are not being saved, reload to retry';

// If any saved key fails to load, the example stays on screen and nothing is written this session.
let storageBlocked = false;
async function saveKey(k: string, v: string): Promise<boolean> {
  if (storageBlocked) return false;
  return writeStored(k, v);
}

// A rule counts as work when its label contains the word "work" or "job"; "job" means full-time.
const isWorkRule = (x: any) => x?.enabled !== false && /\b(work|job)\b/i.test(x?.label || '');
const isJobRule = (x: any) => x?.enabled !== false && /\bjob\b/i.test(x?.label || '');

const tape = FIEngine.parseTape(embeddedCsv);
const TAPE_LAST = tape[tape.length - 1].year;
// Broke starts and median ending dollars of SELF_CHECK, from tests/engine.test.mjs.
const CHECK_EXPECTED = '126/4/2116660';

export function App() {
  const [sc, setSc] = useState<Scenario>(() => clone(EXAMPLE));
  const [loaded, setLoaded] = useState(false);
  const [noSaved, setNoSaved] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  // True after a settings or rules edit (or import). Until then, with nothing stored, nothing is saved.
  const [edited, setEdited] = useState(false);
  const [slots, setSlots] = useState<Record<string, Scenario>>({});
  const [mode, setMode] = useState<'real' | 'nominal'>('real');
  const [pick, setPick] = useState<number | null>(null);
  const [sort, setSort] = useState<{ k: string; d: 1 | -1 }>({ k: 'start', d: 1 });
  const details = true;
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  useEffect(() => {
    (async () => {
      const reads = await Promise.all([CUR_KEY, SLOTS_KEY, UI_KEY].map(k => readStored(k, 3)));
      const [pc, ps, pu] = [parseRead<any>(reads[0]), parseRead<any>(reads[1]), parseRead<any>(reads[2])];
      if ([pc, ps, pu].some(x => x.status === 'error')) {
        // Read failed: keep defaults on screen and write none of the three keys this session.
        storageBlocked = true; setReadFailed(true); setLoaded(true); return;
      }
      if (pc.status === 'absent' || !pc.value?.settings) setNoSaved(true);
      const cur = pc.value, sl = ps.value, ui = pu.value;
      try { if (cur) { const x = clone(cur); if (x?.settings) setSc(normalize(x)); } } catch { /* keep defaults */ }
      try { if (sl && typeof sl === 'object') setSlots(sl); } catch { /* none */ }
      try {
        if (ui) {
          const u = ui;
          if (u.mode === 'real' || u.mode === 'nominal') setMode(u.mode);
          if (u.pick === null || typeof u.pick === 'number') setPick(u.pick);
          if (u.sort?.k) setSort(u.sort);
        }
      } catch { /* none */ }
      setLoaded(true);
    })();
  }, []);
  // Autosave (debounced) only after saved state has loaded; retry when a write fails.
  // Nothing stored: save only after a settings or rules edit, never after a sort, mode or analog change.
  const canSave = loaded && !readFailed && (!noSaved || edited);
  const snapshot = loaded ? JSON.stringify(sc) + '|' + JSON.stringify({ mode, pick, sort, details }) : '';
  const [retry, setRetry] = useState(0);
  const [baseline, setBaseline] = useState<string | null>(null);
  useEffect(() => { if (loaded && baseline === null) setBaseline(snapshot); }, [loaded, snapshot, baseline]);
  useEffect(() => {
    if (!canSave || baseline === null || (snapshot === baseline && retry === 0)) return;
    setSaveState('saving');
    const id = setTimeout(async () => {
      const [a, b] = await Promise.all([saveKey(CUR_KEY, JSON.stringify(sc)), saveKey(UI_KEY, JSON.stringify({ mode, pick, sort, details }))]);
      setSaveState(a && b ? 'saved' : 'failed');
    }, 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot, retry, baseline, canSave]);
  useEffect(() => {
    if (saveState !== 'failed') return;
    const again = () => setRetry(x => x + 1);
    const id = setTimeout(again, 5000);
    document.addEventListener('visibilitychange', again);
    return () => { clearTimeout(id); document.removeEventListener('visibilitychange', again); };
  }, [saveState]);

  const set = (fn: (s: any) => void) => { setEdited(true); setSc(p => { const n = clone(p); fn(n.settings); return n; }); };
  const setRules = (fn: (r: any[]) => void) => { setEdited(true); setSc(p => { const n = clone(p); fn(n.rules); return n; }); };


  // Paint a light shell first so the page signals ready quickly on phones, then run the engine.
  const [booted, setBooted] = useState(false);
  useEffect(() => { const id = setTimeout(() => setBooted(true), 30); return () => clearTimeout(id); }, []);
  useEffect(() => {
    const el = document.querySelector('.fi-sticky') as HTMLElement | null;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--fi-sticky-h', el.offsetHeight + 8 + 'px'));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const setPw = (fn: (p: PreWork) => void) => set(x => { const p = { ...PREWORK_DEFAULT, ...(x.prework || {}) }; fn(p); x.prework = p; });
  const pw: PreWork = { ...PREWORK_DEFAULT, ...(sc.settings.prework || {}) };
  const eff = useMemo(() => applyPrework(sc.settings), [sc.settings]);
  const effD = useDeferredValue(eff);
  const rulesD = useDeferredValue(sc.rules);
  const res = useMemo(() => {
    if (!booted) return { r: null, err: null };
    try { return { r: FIEngine.simulate(tape, effD, rulesD), err: null }; }
    catch (e: any) { return { r: null, err: String(e?.message || e) }; }
  }, [effD, rulesD, booted]);
  const check = useMemo(() => {
    if (!booted) return null;
    try { const x = FIEngine.simulate(tape, SELF_CHECK.settings, SELF_CHECK.rules).stats; return `${x.count}/${x.broke}/${Math.round(x.endReal.p50)}`; }
    catch { return 'error'; }
  }, [booted]);

  const s = effD;
  // No start year has enough history: show a message instead of a reassuring 0/0.
  const noWindows = !!res.r && res.r.windows.length === 0;
  const r = noWindows ? null : res.r;
  const mixOff = (['start', 'end'] as const).filter(k => (k === 'start' || s.allocation.glideOn) && Math.abs(s.allocation[k].reduce((a: number, b: number) => a + b, 0) - 1) > 0.001);
  const fy = s.firstCalendarYear ?? NEXT_YEAR;
  const early = earlyOf(s);
  const n = s.years;
  const win = r?.windows.find((w: any) => w.start === pick) || null;
  const bucketNames: string[] = r ? Object.keys(r.stats.buckets) : [];
  const pKey = mode === 'real' ? 'real' : 'nominal';
  const sKey = mode === 'real' ? 'spend' : 'spendNominal';
  const aLabel = win ? `${win.start} start` : '';
  // Work rules: the plan's paid-work rule plus any rule whose label mentions work or a job.
  const workIds = useMemo(() => new Set<string>(sc.rules.filter(isWorkRule).map((x: any) => x.id)), [sc.rules]);
  // Full-time work rules only: label contains "job". The similar-markets table, FT yrs and the red chart bars count these.
  const ftIds = useMemo(() => new Set<string>(sc.rules.filter(isJobRule).map((x: any) => x.id)), [sc.rules]);
  const eras = useEras(tape, effD, rulesD, ftIds, booted);
  // Optional similarity weighting of the 40-year header stats and bands (windows without a similarity score weigh 0).
  const wOn = !!(eras.S.weightOn && r);
  const wt = (w: any) => (wOn ? eras.weightOf(w.start) : 1);
  const wNeff = r && wOn ? neff(r.windows.map(wt)) : NaN;
  const bandsW: any[] = useMemo(() => {
    if (!r) return [];
    if (!wOn) return r.bands;
    const ws = r.windows.map((w: any) => eras.weightOf(w.start));
    return r.bands.map((b: any, t: number) => {
      const o: any = { ...b };
      (['real', 'nominal', 'spend', 'spendNominal'] as const).forEach(k => { o[k] = wdistro(r.windows.map((w: any) => w[k][t]), ws); });
      if (b.runway) o.runway = wdistro(r.windows.map((w: any) => w.runway ? w.runway[t] : NaN), ws);
      o.buckets = {}; Object.keys(b.buckets || {}).forEach(k => { o.buckets[k] = wdistro(r.windows.map((w: any) => w.buckets[k] ? w.buckets[k][t] : 0), ws); });
      return o;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, wOn, eras.simBy]);
  const cats: Cat[] = useMemo(() => (win && details ? categories(win, s, sc.rules, n, workIds) : []), [win, details, s, sc.rules, n, workIds]);
  const sCats = spendCats(cats), iCats = incomeCats(cats);
  const sumKind = (k: Cat['kind']) => Array.from({ length: n }, (_, t) => totalAt(cats.filter(c => c.kind === k), t));
  // One line per category (each withdrawal row, rule extra, income source and work rule), not per kind.
  const spendLines = details && win ? cats.filter(c => c.kind !== 'bucket').map(c => ({
    label: c.label, values: c.values, color: colorOf(cats, c), dash: c.kind === 'income',
  })).filter(L => L.values.some(v => v > 0.5)) : undefined;
  const workMarks: ('casual' | 'ft' | null)[] | null = win ? Array.from({ length: n }, (_, t) => {
    const f: string[] = (win.detail?.[t]?.fired || []).filter((id: string) => workIds.has(id));
    return !f.length ? null : f.some(id => ftIds.has(id)) ? 'ft' : 'casual';
  }) : null;
  const marks = win ? Array.from({ length: n }, (_, t) => (win.brokeFlags?.[t] ? 'broke' : win.forcedFlags?.[t] ? 'forced' : null)) : null;

  // Year-level view: every (window, year) pair. Broke years run from the year the money ran out to the end.
  const yearSplit = (w: any) => {
    let brokeYrs = 0, forced = 0, held = 0;
    for (let t = 0; t < n; t++) {
      if (w.brokeFlags?.[t]) brokeYrs++;
      else if (w.forcedFlags?.[t]) forced++;
      else held++;
    }
    return { brokeYrs, forced, held };
  };
  const yrs = useMemo(() => {
    if (!r) return null;
    let held = 0, forced = 0, broke = 0;
    r.windows.forEach((w: any) => { const y = yearSplit(w); held += y.held; forced += y.forced; broke += y.brokeYrs; });
    return { held, forced, broke, total: r.windows.length * n };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, n]);
  const wmed = (w: any) => {
    if (w._med) return w._med;
    const d: any[] = w.detail || [];
    const tot = (o: any) => Object.values(o || {}).reduce((a: number, b: any) => a + b, 0) as number;
    const med = (a: number[]) => { const x = a.slice().sort((p, q) => p - q); const k = x.length; return k ? (k % 2 ? x[(k - 1) / 2] : (x[k / 2 - 1] + x[k / 2]) / 2) : 0; };
    const core = d.map(x => Math.max(0, x.core - tot(x.carved))), ww = d.map(x => tot(x.withdrawals)), xx = d.map(x => tot(x.extras)), ii = d.map(x => tot(x.incomes));
    w._med = { core: med(core), w: med(ww), x: med(xx), i: med(ii), net: med(d.map((_, t) => core[t] + ww[t] + xx[t] - ii[t])) };
    return w._med;
  };
  // Per-window work summary: years any work rule fired, full-time years (rules with "job" in the label), and work income (real).
  const workOf = (w: any) => {
    let yrs = 0, ft = 0, inc = 0;
    (w.detail || []).forEach((d: any) => {
      const f: string[] = (d.fired || []).filter((id: string) => workIds.has(id));
      if (f.length) { yrs++; if (f.some(id => ftIds.has(id))) ft++; }
      workIds.forEach(id => { inc += d.incomes?.[id] || 0; });
    });
    return { yrs, ft, inc };
  };
  const rows = useMemo(() => {
    if (!r) return [];
    const val = (w: any, k: string) => {
      switch (k) {
        case 'start': return w.start;
        case 'broke': return w.brokeYear ?? Infinity;
        case 'forced': return yearSplit(w).forced;
        case 'held': return yearSplit(w).held;
        case 'wyrs': return workOf(w).yrs;
        case 'wft': return workOf(w).ft;
        case 'winc': return workOf(w).inc;
        case 'smin': return w.spendStats.min;
        case 'smed': return w.spendStats.p50;
        case 'smax': return w.spendStats.max;
        case 'savg': return winMetrics(w, fy, s.startAge, early).spendAvg;
        case 'sgavg': return winMetrics(w, fy, s.startAge, early).spendGiftsAvg;
        case 'bavg': return winMetrics(w, fy, s.startAge, early).earlyAvg;
        case 'low': return winMetrics(w, fy, s.startAge, early).low;
        case 'end': return w[pKey][n - 1];
        case 'dcore': return wmed(w).core;
        case 'dw': return wmed(w).w;
        case 'dx': return wmed(w).x;
        case 'di': return wmed(w).i;
        case 'dnet': return wmed(w).net;
        default: return w.bucketTotals[k.slice(2)] || 0;
      }
    };
    return r.windows.slice().sort((a: any, b: any) => (val(a, sort.k) - val(b, sort.k)) * sort.d);
  }, [r, sort, pKey, n, workIds, fy, s.startAge, early]);

  const [io, setIo] = useState('');
  const [slotName, setSlotName] = useState('');
  const [msg, setMsg] = useState('');
  const writeSlots = (x: Record<string, Scenario>) => { setSlots(x); if (readFailed) { setMsg(READ_FAIL_MSG); return; } saveKey(SLOTS_KEY, JSON.stringify(x)).then(ok => { if (!ok) setMsg('Slot not saved to Grafana yet; try again in a moment.'); }); };
  const apply = (x: any) => { const y = normalize(x); setEdited(true); setSc(y); return y; };
  // Import JSON writes fi-planner-current at once (not through the debounced autosave).
  const importScenario = (x: any, ok: string) => {
    const y = apply(x);
    if (readFailed) { setMsg(ok + ' (not saved: ' + READ_FAIL_MSG + ')'); return; }
    setSaveState('saving');
    saveKey(CUR_KEY, JSON.stringify(y)).then(done => { setSaveState(done ? 'saved' : 'failed'); setMsg(done ? ok + ' and saved' : ok + '; save failed, retrying'); });
  };

  const th = (k: string, label: string) => (
    <th aria-sort={sort.k === k ? (sort.d === 1 ? 'ascending' : 'descending') : 'none'}>
      <button className="fi-sort" onClick={() => setSort(p => ({ k, d: p.k === k ? (p.d === 1 ? -1 : 1) : 1 }))}>
        {label}{sort.k === k ? (sort.d === 1 ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );
  // Results block for the Markdown report: settings, rules, headline stats and (with a year) the year-by-year path.
  const resultsBlock = () => {
    const R = (v: any) => (typeof v === 'number' && isFinite(v) ? Math.round(v) : v);
    const st = s.strategy || {};
    const settings = { years: n, firstYear: fy, startAge: s.startAge, initial: s.initial, strategy: st, runway: s.runway,
      incomes: (s.incomes || []).filter((x: any) => !x.disabled).map((x: any) => ({ label: x.label, amount: x.amount, start: x.start, years: x.years, forever: x.forever })),
      withdrawals: (s.withdrawals || []).filter((x: any) => !x.disabled).map((x: any) => ({ label: x.label, amount: x.amount, start: x.start, years: x.years, forever: x.forever })) };
    const rules = sc.rules.filter((x: any) => x.enabled !== false).map((x: any) => ({ label: x.label, when: x.when, action: x.action, work: workIds.has(x.id) }));
    if (win) {
      const k = workOf(win), y = yearSplit(win);
      const path = Array.from({ length: n }, (_, t) => {
        const d = win.detail?.[t] || {};
        const sum = (o: any) => Object.values(o || {}).reduce((a: number, b: any) => a + (b || 0), 0) as number;
        return { yr: fy + t, age: s.startAge + t, port: R(win.real[t]), runway: win.runway ? R(win.runway[t]) : undefined, spend: R(win.spend[t]), gains: R(d.gains),
          income: R(sum(d.incomes)), withdrawals: R(sum(d.withdrawals)), extras: R(sum(d.extras)), toGifts: R(d.toBuckets),
          work: workMarks?.[t] || undefined, mark: marks?.[t] || undefined };
      });
      return { scope: `${win.start} market start`, settings, rules, result: { failed: !!win.broke, brokeYear: win.brokeYear ? fy + win.brokeYear - 1 : null,
        floorYears: y.forced, workYears: k.yrs, fullTimeYears: k.ft, workIncome: R(k.inc), endingReal: R(win.real[n - 1]), ...(() => { const M = winMetrics(win, fy, s.startAge, early); return { spendAvg: R(M.spendAvg), spendGiftsAvg: R(M.spendGiftsAvg), earlySpendAvg: R(M.earlyAvg), lowWater: R(M.low), lowWaterYear: M.lowYear, lowWaterAge: M.lowAge }; })(), gifts: R(Object.values(win.bucketTotals || {}).reduce((a: number, b: any) => a + b, 0)) }, path };
    }
    const mOf = (w: any) => { const M = winMetrics(w, fy, s.startAge, early); return { spend_avg: R(M.spendAvg), spend_gifts_avg: R(M.spendGiftsAvg), gifts_total: R(M.giftsTotal), early_spend_avg: R(M.earlyAvg), low_water: R(M.low), low_water_year: M.lowYear, low_water_age: M.lowAge }; };
    const per = r.windows.map((w: any) => ({ start: w.start, broke: !!w.broke, floor: yearSplit(w).forced, work: workOf(w).yrs, end: R(w.real[n - 1]), ...mOf(w) }));
    const q = (k: string, p: number, wv?: number[]) => R(wpct(per.map((x: any) => x[k]), wv || per.map(() => 1), p));
    const lowMin = per.reduce((a: any, x: any) => (!a || x.low_water < a.low_water ? x : a), null);
    const spending = { definitions: 'real dollars; lifestyle spend = core spend + rule extras (no withdrawal rows, no gifts); early years = ' + fy + '–' + (fy + early - 1) + '; low water = min end-of-year real total; left unspent = ending real total at age ' + (s.startAge + n),
      spend_avg: { p50: q('spend_avg', 0.5), p10: q('spend_avg', 0.1) }, spend_gifts_avg: { p50: q('spend_gifts_avg', 0.5) }, gifts_total: { p50: q('gifts_total', 0.5) },
      early_spend_avg: { p50: q('early_spend_avg', 0.5), p10: q('early_spend_avg', 0.1) },
      low_water: { p10: q('low_water', 0.1), min: lowMin ? { amount: lowMin.low_water, start: lowMin.start, year: lowMin.low_water_year, age: lowMin.low_water_age } : null },
      left_unspent: { p50: q('end', 0.5), p10: q('end', 0.1) },
      ...(wOn ? { similarity_weighted: (() => { const wv = r.windows.map((w: any) => eras.weightOf(w.start)); return { spend_avg: { p50: q('spend_avg', 0.5, wv), p10: q('spend_avg', 0.1, wv) }, early_spend_avg: { p50: q('early_spend_avg', 0.5, wv), p10: q('early_spend_avg', 0.1, wv) }, low_water_p10: q('low_water', 0.1, wv), left_unspent: { p50: q('end', 0.5, wv), p10: q('end', 0.1, wv) } }; })() } : {}) };
    const worst = per.slice().sort((a: any, b: any) => b.work - a.work || a.end - b.end).slice(0, 10);
    return { scope: `all ${r.windows.length} historical windows`, settings, rules,
      result: { count: r.stats.count, failures: r.stats.broke, heldLine: r.stats.heldLine, endingReal: { p10: R(r.stats.endReal.p10), p50: R(r.stats.endReal.p50) },
        windowYears: yrs, worstByWork: worst, failedStarts: per.filter((x: any) => x.broke).map((x: any) => x.start), spending }, perWindow: per };
  };
  const report = () => {
    let ev: any; try { ev = resultsBlock(); } catch (e: any) { ev = { error: String(e?.message || e) }; }
    const J = (x: any) => '```json\n' + JSON.stringify(x, null, 2) + '\n```\n';
    return `# FI planner report\n\nMade ${new Date().toISOString().slice(0, 10)}. Scope: ${ev?.scope ?? 'n/a'}. A retirement plan backtested against historical market windows (${tape[0].year}–${TAPE_LAST}). Dollars are inflation adjusted.\n\n## Scenario\n\n${J(sc)}\n## Before you retire\n\n${J(pw.on ? preworkEffect(sc.settings.initial, pw, pw.stop) : { on: false })}\n## Results\n\n${J(ev)}\n## Markets like today\n\n${J(eras.marketBlock())}`;
  };
  // Grafana writes the file and asks the viewer to confirm. The text also lands in the box, for copying.
  const save = async (text: string, req: Parameters<typeof grafana.downloadFile>[0]) => {
    setIo(text); setMsg('Also in the box below, to copy.');
    try { const x = await grafana.downloadFile(req); if (x.status === 'cancelled') setMsg('Download cancelled. The text is in the box below.'); }
    catch { setMsg('Download not available. Copy the text from the box below.'); }
  };

  return (
    <div className="fi-page">
      <div className="fi-sticky">
      <header className="fi-top">
        <div>
          <h1 className="dm-page-title">FI planner</h1>
          <div className="dm-meta">
            {r ? `${r.stats.count} historical windows` : '–'} · {n} years from {fy} · age {s.startAge} · markets {tape[0].year}–{TAPE_LAST}
          </div>
        </div>
        <div className="fi-inline">
          <span className={'fi-save ' + (readFailed ? 'failed' : saveState)} role="status">
            {!loaded ? 'loading saved settings…' : readFailed ? READ_FAIL_MSG : noSaved && saveState === 'idle' ? 'example numbers, nothing saved yet' : saveState === 'saving' ? 'saving…' : saveState === 'saved' ? 'settings saved' : saveState === 'failed' ? 'not saved yet, retrying' : ''}
          </span>
          {r && <label className="fi-inline">analog
            <select className="fi-sel" aria-label="analog start year" value={pick ?? ''} onChange={e => setPick(e.target.value ? +e.target.value : null)}>
              <option value="">none</option>
              {r.windows.map((w: any) => <option key={w.start} value={w.start}>{w.start}{w.broke ? ' (broke)' : ''}</option>)}
            </select>
          </label>}
          <div className="dm-segmented" role="group" aria-label="Dollars">
            <button aria-pressed={mode === 'real'} onClick={() => setMode('real')}>real</button>
            <button aria-pressed={mode === 'nominal'} onClick={() => setMode('nominal')}>nominal</button>
          </div>
        </div>
      </header>

      {!r && !res.err && !noWindows && <div className="dm-caption fi-boot">Running the historical windows…</div>}
      {res.err && <div className="fi-err">Engine error: {res.err}</div>}
      {noWindows && <div className="fi-err">No start year has {n} years of history after it ({tape[0].year}–{TAPE_LAST}). Lower Years, clear the market start years, or turn on Loop history.</div>}
      {mixOff.length > 0 && <div className="fi-err">The {mixOff.join(' and ')} mix under Allocation adds up to {mixOff.map(k => Math.round(1000 * s.allocation[k].reduce((a: number, b: number) => a + b, 0)) / 10 + '%').join(' and ')}. It should be 100%.</div>}

      {r && (
        <div className="dm-figures fi-stats">
          {(() => {
            const ws: any[] = win ? [win] : r.windows;
            const v = ws.flatMap((w: any) => (w[sKey] || []) as number[]).filter((x: number) => Number.isFinite(x)).sort((a: number, b: number) => a - b);
            const k = v.length;
            let med = k ? (k % 2 ? v[(k - 1) / 2] : (v[k / 2 - 1] + v[k / 2]) / 2) : NaN;
            let tot = v.reduce((a: number, b: number) => a + b, 0);
            let avgYr = k ? tot / k : NaN, avgLife = tot / ws.length;
            if (wOn && !win) {
              const vv: number[] = [], ww: number[] = [];
              ws.forEach((w: any) => (w[sKey] || []).forEach((x: number) => { if (Number.isFinite(x)) { vv.push(x); ww.push(wt(w)); } }));
              const W = ww.reduce((a, b) => a + b, 0);
              med = wpct(vv, ww, 0.5); tot = vv.reduce((a, x, i) => a + x * ww[i], 0); avgYr = W ? tot / W : NaN;
              const Ww = ws.reduce((a: number, w: any) => a + wt(w), 0); avgLife = Ww ? ws.reduce((a: number, w: any) => a + wt(w) * (w[sKey] || []).filter((x: number) => Number.isFinite(x)).reduce((p: number, q: number) => p + q, 0), 0) / Ww : NaN;
            }
            const scope = win ? `${win.start} start` : wOn ? `similarity-weighted · eff. N ${wNeff.toFixed(1)}` : `all ${ws.length} windows`;
            return <>
              <Stat label={`Median annual spend (${mode})`} value={usd100(med)} sub={scope} />
              <Stat label={`Avg annual spend (${mode})`} value={usd100(avgYr)} sub={scope} />
              <Stat label={`Avg lifetime spend (${mode})`} value={usd100(avgLife)} sub={scope} />
            </>;
          })()}
          {win
            ? <Stat label="Failure" value={win.broke ? 'yes' : 'no'} sub={win.broke ? `broke ${fy + (win.brokeYear ?? 1) - 1}` : `${win.start} start`} bad={!!win.broke} good={!win.broke} />
            : wOn ? (() => { const W = r.windows.reduce((a: number, w: any) => a + wt(w), 0), b = r.windows.reduce((a: number, w: any) => a + (w.broke ? wt(w) : 0), 0); return <Stat label="Failure (similarity-weighted)" value={pct(W ? 100 * b / W : 0)} sub={`${r.stats.broke}/${r.stats.count} unweighted · eff. N ${wNeff.toFixed(1)}`} bad={b > 0} />; })()
            : <Stat label="Failure" value={`${r.stats.broke}/${r.stats.count}`} sub={pct(r.stats.count ? 100 * r.stats.broke / r.stats.count : 0)} bad={r.stats.broke > 0} />}
          {!s.runway?.on ? null : win
            ? (() => { const y = yearSplit(win); return <Stat label="Years forced to floor" value={`${y.forced}/${n}`} sub={`${win.start} start · ${pct(100 * y.forced / n)}`} bad={y.forced > 0} />; })()
            : wOn ? (() => { const W = r.windows.reduce((a: number, w: any) => a + wt(w), 0), f = r.windows.reduce((a: number, w: any) => a + wt(w) * yearSplit(w).forced, 0); return <Stat label="Years forced to floor (weighted)" value={`${(W ? f / W : 0).toFixed(2)}/${n}`} sub={`${pct(W ? 100 * f / W / n : 0)} · eff. N ${wNeff.toFixed(1)}`} bad={f > 0} />; })()
            : yrs && <Stat label="Years forced to floor" value={`${yrs.forced.toLocaleString()}/${yrs.total.toLocaleString()}`} sub={pct(100 * yrs.forced / yrs.total)} bad={yrs.forced > 0} />}
          {workIds.size > 0 && (() => {
            const ws: any[] = win ? [win] : r.windows;
            // A year counts once if any work rule fired in it (casual work, full-time job, ...).
            const yw = (w: any) => (win ? 1 : wt(w));
            const yrsW = ws.reduce((t: number, w: any) => t + yw(w) * (w.detail || []).filter((d: any) => (d.fired || []).some((id: string) => workIds.has(id))).length, 0);
            const Wn = ws.reduce((t: number, w: any) => t + yw(w), 0);
            const tot = Wn * n;
            // Work income = income from work rules (detail.incomes keyed by rule id), real dollars.
            const inc = ws.reduce((t: number, w: any) => t + yw(w) * (w.detail || []).reduce((u: number, d: any) => u + [...workIds].reduce((v: number, id) => v + (d.incomes?.[id] || 0), 0), 0), 0);
            if (wOn && !win) return <>
              <Stat label="Years with work income (weighted)" value={`${(Wn ? yrsW / Wn : 0).toFixed(2)}/${n}`} sub={`per window · ${pct(tot ? 100 * yrsW / tot : 0)}`} bad={yrsW > 0} />
              <Stat label="Work income, cumulative (real)" value={usd100(Wn ? inc / Wn : NaN)} sub="weighted avg per window" />
            </>;
            return <>
              <Stat label="Years with work income" value={`${yrsW.toLocaleString()}/${tot.toLocaleString()}`} sub={`${win ? win.start + ' start' : 'all windows'} · ${pct(tot ? 100 * yrsW / tot : 0)}`} bad={yrsW > 0} />
              <Stat label="Work income, cumulative (real)" value={usd100(win ? inc : inc / ws.length)} sub={win ? `${win.start} start` : 'avg per window'} />
            </>;
          })()}
          {bucketNames.length > 0 && (() => { const ws: any[] = win ? [win] : r.windows; const yw = (w: any) => (win ? 1 : wt(w)); const W = ws.reduce((a: number, w: any) => a + yw(w), 0);
            return <Stat label="Avg lifetime gifts (real)" value={usd100(W ? ws.reduce((a: number, w: any) => a + yw(w) * (Object.values(w.bucketTotals || {}) as number[]).reduce((p, q) => p + (q || 0), 0), 0) / W : NaN)} sub={win ? `${win.start} start` : wOn ? 'similarity-weighted' : 'all windows'} />; })()}
          {(() => {
            // Spending capacity and low water mark, real, from the engine's per-year detail.
            const ws: any[] = win ? [win] : r.windows, M = ws.map((w: any) => winMetrics(w, fy, s.startAge, early)), wv = ws.map((w: any) => (win ? 1 : wt(w)));
            const P = (k: 'spendAvg' | 'low' | 'end', p: number) => wpct(M.map(m => m[k]), wv, p);
            let mi = -1; M.forEach((m, i) => { if (wv[i] > 0 && (mi < 0 || m.low < M[mi].low)) mi = i; });
            const scope = win ? `${win.start} start` : wOn ? 'similarity-weighted' : 'all windows';
            const lo = mi >= 0 ? M[mi] : null;
            return <>
              <Stat label="Lifestyle spend / yr (real)" value={usd100(P('spendAvg', 0.5))} sub={win ? `window avg · ${scope}` : `median window · p10 ${usd100(P('spendAvg', 0.1))} · ${scope}`} />
              <Stat label="Low water (real)" value={usd100(win ? lo?.low : P('low', 0.1))} sub={win ? `${lo?.lowYear} · age ${lo?.lowAge}` : `p10 · min ${usd100(lo?.low)} (${ws[mi]?.start} start, ${lo?.lowYear}, age ${lo?.lowAge})`} />
              <Stat label={`Left unspent at ${s.startAge + n} (real)`} value={usd100(P('end', 0.5))} sub={win ? scope : `median · p10 ${usd100(P('end', 0.1))} · ${scope}`} />
            </>;
          })()}
        </div>
      )}

      </div>
      <div className="fi-main">
        <aside className="fi-side">
          <Knobs s={sc.settings} set={set} />
          <details className="fi-group" id="fi-scenarios">
            <summary>Scenarios</summary>
            <div className="fi-group-body">
              <div className="fi-inline">
                <button className="dm-button sm" onClick={() => { apply(EXAMPLE); setMsg('Back to the example scenario.'); }}>Reset to the example</button>
              </div>
              <div className="fi-inline">
                <input className="fi-txt" placeholder="slot name" aria-label="slot name" value={slotName} onChange={e => setSlotName(e.target.value)} />
                <button className="dm-button sm" disabled={!slotName.trim()} onClick={() => { writeSlots({ ...slots, [slotName.trim()]: clone(sc) }); setMsg(`Saved "${slotName.trim()}"`); }}>Save</button>
              </div>
              {Object.keys(slots).map(k => (
                <div key={k} className="fi-inline">
                  <span className="fi-slot">{k}</span>
                  <button className="dm-button sm" onClick={() => { apply(slots[k]); setMsg(`Loaded "${k}"`); }}>Load</button>
                  <button className="dm-button sm" onClick={() => { const x = { ...slots }; delete x[k]; writeSlots(x); }}>Delete</button>
                </div>
              ))}
              <div className="fi-inline">
                <button className="dm-button sm" onClick={() => save(JSON.stringify(sc, null, 2), { format: 'json', filename: 'fi-scenario.json', data: clone(sc) as any })}>Export scenario</button>
                <button className="dm-button sm" onClick={() => { const md = report(); void save(md, { format: 'markdown', filename: 'fi-planner-report.md', text: md }); }}>Export report</button>
                <label className="dm-button sm fi-file">Import file
                  <input type="file" accept=".json,application/json" onChange={async e => {
                    const f = e.target.files?.[0]; if (!f) return;
                    try { const x = JSON.parse(await f.text()); if (!x.settings) throw new Error('no settings'); importScenario(x, 'Imported ' + f.name); }
                    catch (err: any) { setMsg('Import failed: ' + err.message); }
                  }} />
                </label>
                <button className="dm-button sm" disabled={!io.trim()} onClick={() => {
                  try { const x = JSON.parse(io); if (!x.settings) throw new Error('no settings'); importScenario(x, 'Applied JSON'); }
                  catch (err: any) { setMsg('Import failed: ' + err.message); }
                }}>Apply pasted</button>
              </div>
              <textarea className="fi-io" aria-label="scenario JSON" placeholder='{"settings": …, "rules": […]}' value={io} onChange={e => setIo(e.target.value)} />
              {msg && <div className="dm-caption">{msg}</div>}
            </div>
          </details>
        </aside>

        <main className="fi-content">
          <details className="dm-section fi-rules-sec" open={loaded && noSaved && !edited ? true : undefined}>
            <summary className="dm-section-head"><h2>Start here</h2><span>replace the example with your numbers</span></summary>
            <ol className="fi-guide">
              <li><b>Portfolio:</b> enter what you have today, your age in the first year, and how many years the plan should last.</li>
              <li><b>Strategy:</b> choose how much to withdraw. <i>constant</i> at 4% is the classic "4% rule".</li>
              <li><b>Income and withdrawal rows:</b> add Social Security, a pension, a mortgage or a one-time cost. "Start" counts years from the first year, so 0 is the first year and 10 is ten years later.</li>
              <li><b>Before you retire:</b> turn it on if you're still working, and compare stop dates.</li>
              <li><b>Read the result:</b> each window replays your plan through real history from one start year. "Failure" counts the windows where the money ran out. Pick a start year at the top right to see one of them in detail.</li>
            </ol>
            <div className="dm-caption">Edits save to your own Grafana login. To back them up or move them, use Scenarios, then Export scenario. Hover any underlined term for its meaning.</div>
          </details>
          <details className="dm-section fi-rules-sec" open={pw.on || undefined}>
            <summary id="prework-sum" className="dm-section-head"><h2>Before you retire</h2><span>{pw.on ? `working through ${pw.stop}` : 'off: withdrawals start from today\'s savings'}</span></summary>
            {booted ? <PreWorkPanel settings={sc.settings} setPw={setPw} tape={tape} rules={sc.rules} /> : <div className="dm-caption">Running backtest…</div>}
          </details>
          <details className="dm-section fi-rules-sec">
            <summary className="dm-section-head"><h2>Spending rules <span className="fi-lbl">({sc.rules.filter((x: any) => x.enabled !== false).length}/{sc.rules.length} on)</span></h2><span>evaluated in order each year; effects stack</span></summary>
            <div className="fi-note">Dynamic adjustments that fire only when their conditions are met (e.g. cut spending in a bear market, take part-time work, or gift surplus). Put "work" in a rule's label to count it in work years, or "job" to count it as full-time work.</div>
            <div><RulesEditor rules={sc.rules} setRules={setRules} stats={r?.rules || []} /></div>
          </details>

          {r && <section className="dm-section">
            <div className="dm-section-head">
              <h2>Paths across all start years</h2>
              {wOn && !win && <span>bands weighted by similarity to today · eff. N {wNeff.toFixed(1)} of {r.windows.length}</span>}
            </div>
            <div className="fi-charts">
              <BandChart title={`Portfolio (${mode})`} extremes bands={bandsW.map((b: any) => b[pKey])} analog={win ? win[pKey] : null} analogLabel={aLabel} firstYear={fy} startAge={s.startAge} marks={marks} work={workMarks} />
              {!(details && win) && <BandChart title={`Personal spend (${mode})`} extremes bands={bandsW.map((b: any) => b[sKey])} analog={win ? win[sKey] : null} analogLabel={aLabel} firstYear={fy} startAge={s.startAge} marks={marks} work={workMarks} lines={spendLines} />}
              {details && win && <StackChart title={`Where ${win.start} start's spending comes from (real)`} cats={cats} firstYear={fy} startAge={s.startAge} marks={marks} work={workMarks} />}
              {details && !win && <div className="dm-caption">Pick an analog start year to see spending and income by category.</div>}
              {s.runway?.on && r.bands[0]?.runway && <BandChart title="Runway balance (real)" bands={bandsW.map((b: any) => b.runway)} analog={win?.runway || null} analogLabel={aLabel} firstYear={fy} startAge={s.startAge} marks={marks} work={workMarks} note={mode === 'nominal' ? 'Engine reports runway in real dollars only.' : undefined} />}
              {bucketNames.map(b => (
                <BandChart key={b} title={`Bucket: ${b} (real, per year)`} bands={bandsW.map((x: any) => x.buckets[b])} analog={win ? (win.buckets[b] || new Array(n).fill(0)) : null} analogLabel={aLabel} firstYear={fy} startAge={s.startAge} marks={marks} work={workMarks} />
              ))}
            </div>
          </section>}

          {r && win && <details className="dm-section fi-rules-sec">
            <summary className="dm-section-head"><h2>{win.start} start, year by year</h2>
              <span>{(() => { const y = yearSplit(win); return `held ${y.held}/${n} yrs · forced to floor ${y.forced} yrs · ${win.broke ? `broke from year ${win.brokeYear} (${fy + win.brokeYear - 1}), ${y.brokeYrs} yrs` : 'never broke'}`; })()} · {mode}</span></summary>
            <MarketChart win={win} tape={tape} n={n} loop={!!s.loop} firstYear={fy} startAge={s.startAge} mode={mode} />
            <div className="fi-scroll short">
              <table className="dm-table">
                <thead><tr><th>Year</th><th>Age</th><th>Market</th><th>Spend</th><th>Portfolio</th>{win.runway && <th>Runway (real)</th>}{bucketNames.map(b => <th key={b}>{b} (real)</th>)}
                  {details && sCats.map((c, k) => <th key={c.key} className={k === 0 ? 'cat' : ''} title={c.label}><i className="sw" style={{ background: colorOf(cats, c) }} />{c.label}</th>)}
                  {details && iCats.map((c, k) => <th key={c.key} className={k === 0 ? 'cat' : ''} title={c.label}><i className="sw" style={{ background: colorOf(cats, c) }} />{c.label}</th>)}
                  {details && <th className="cat">Net draw</th>}</tr></thead>
                <tbody>
                  {win[pKey].map((_: number, t: number) => (
                    <tr key={t} className={win.brokeFlags?.[t] ? 'mark-broke' : win.forcedFlags?.[t] ? 'mark-forced' : ''}>
                      <td>{fy + t}{win.brokeFlags?.[t] ? ' ✕ broke' : win.forcedFlags?.[t] ? ' ▲ floor' : ''}</td><td>{s.startAge + t}</td><td>{s.loop ? '' : win.start + t}</td>
                      <td>{usd1(win[sKey][t])}</td><td>{usd1(win[pKey][t])}</td>
                      {win.runway && <td>{usd1(win.runway[t])}</td>}
                      {bucketNames.map(b => <td key={b}>{usd1(win.buckets[b]?.[t] || 0)}</td>)}
                      {details && sCats.map((c, k) => <td key={c.key} className={k === 0 ? 'cat' : ''}>{c.values[t] ? usd1(c.values[t]) : '–'}</td>)}
                      {details && iCats.map((c, k) => <td key={c.key} className={(k === 0 ? 'cat ' : '') + 'inc'}>{c.values[t] ? '−' + usd1(c.values[t]) : '–'}</td>)}
                      {details && <td className="cat">{usd1(totalAt(sCats, t) - totalAt(iCats, t))}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>}

          <details className="dm-section fi-rules-sec">
            <summary id="eras-sum" className="dm-section-head"><h2>Markets like today</h2><span>{`CAPE ${eras.inputs.cape.value.toFixed(1)} · 10y ${eras.inputs.gs10.value.toFixed(2)}% · inflation ${(100 * eras.inputs.infl.value).toFixed(1)}% · closest: ${eras.analogs[0] ? `${eras.analogs[0].year} (${eras.analogs[0].overall.toFixed(1)})` : '–'}`}</span></summary>
            {booted ? <ErasSection e={eras} pickable={new Set((r?.windows || []).map((w: any) => w.start))} onPick={y => setPick(y)} /> : <div className="dm-caption">Running backtest…</div>}
          </details>
          {r && <details className="dm-section fi-rules-sec">
            <summary className="dm-section-head"><h2>Windows</h2><span>click a row to pick it as the analog · {mode} dollars</span></summary>
            <div className="fi-scroll">
              <table id="windows-table" className="dm-table fi-win">
                <thead><tr>
                  {th('start', 'Start')}{th('broke', 'Broke yr')}{th('held', 'Held yrs')}{th('forced', 'Forced yrs')}{th('wyrs', 'Work yrs')}{th('wft', 'FT yrs')}{th('winc', 'Work income (real)')}
                  {th('smin', 'Spend min')}{th('smed', 'Spend median')}{th('smax', 'Spend max')}{th('savg', 'Spend avg')}{th('sgavg', 'Spend + gifts avg')}{th('bavg', `Early spend avg (${fy}–${fy + early - 1})`)}{th('low', 'Low water')}{th('end', 'Ending')}
                  {bucketNames.map(b => <Fragment key={b}>{th('b:' + b, b + ' total')}</Fragment>)}
                  {details && <>{th('dcore', 'Core med')}{th('dw', 'Withdrawals med')}{th('dx', 'Rule extras med')}{th('di', 'Income med')}{th('dnet', 'Net draw med')}</>}
                </tr></thead>
                <tbody>
                  {rows.map((w: any) => (
                    <tr key={w.start} className={(w.start === pick ? 'sel ' : '') + (w.broke ? 'broke' : '')} onClick={() => setPick(w.start)}
                      tabIndex={0} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPick(w.start); } }}>
                      <td>{w.start}{w.start === pick ? ' ●' : ''}</td><td>{w.brokeYear ?? '–'}</td><td>{yearSplit(w).held}</td><td>{yearSplit(w).forced}</td>
                      {(() => { const k = workOf(w); return <><td className={k.yrs ? 'work-c' : ''}>{k.yrs}</td><td className={k.ft ? 'work-f' : ''}>{k.ft}</td><td>{usd1(k.inc)}</td></>; })()}
                      <td>{usd1(w.spendStats.min)}</td><td>{usd1(w.spendStats.p50)}</td><td>{usd1(w.spendStats.max)}</td>
                      {(() => { const M = winMetrics(w, fy, s.startAge, early); return <><td>{usd1(M.spendAvg)}</td><td>{usd1(M.spendGiftsAvg)}</td><td>{usd1(M.earlyAvg)}</td><td>{usd1(M.low)} <span className="fi-lbl">{M.lowYear} · {M.lowAge}</span></td></>; })()}
                      <td>{usd1(w[pKey][n - 1])}</td>
                      {bucketNames.map(b => <td key={b}>{usd1(w.bucketTotals[b] || 0)}</td>)}
                      {details && <><td className="cat">{usd1(wmed(w).core)}</td><td>{usd1(wmed(w).w)}</td><td>{usd1(wmed(w).x)}</td><td className="inc">{usd1(wmed(w).i)}</td><td>{usd1(wmed(w).net)}</td></>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="dm-caption">Spend columns are real dollars. Spend avg = core spend + rule extras, averaged over all years (no withdrawal rows, no gifts); early = {fy}–{fy + early - 1}; low water = lowest end-of-year real total, with year and age.{details && ' Spend median = core + withdrawal rows + rule extras (bucket gifts excluded). Each detail column is its own median, so they do not add up exactly. Net draw = spend minus income.'}</div>
          </details>}
        </main>
      </div>

      <footer className="fi-foot">
        <span className={'dm-status ' + (check === null || check === CHECK_EXPECTED ? 'ok' : 'bad')}>
          Engine check: {check === null ? 'running…' : check === CHECK_EXPECTED ? 'passed' : `failed (${check}, expected ${CHECK_EXPECTED})`}
        </span>
        <span className="dm-caption">History shows what happened, not what will. This is a calculator, not financial advice. US stocks, bonds and inflation, {tape[0].year}–{TAPE_LAST}, calculated from Robert Shiller's dataset (shillerdata.com). Taxes are not modeled.</span>
      </footer>
    </div>
  );
}

function Stat({ label, value, sub, bad, good }: { label: string; value: string; sub?: string; bad?: boolean; good?: boolean }) {
  return (
    <div className="fi-stat">
      <span className="lbl">{label}</span>
      <span className={'val dm-mono' + (bad ? ' bad' : good ? ' good' : '')}>{value}</span>
      {sub && <span className="sub dm-mono">{sub}</span>}
    </div>
  );
}
