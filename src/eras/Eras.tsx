/* eslint-disable @typescript-eslint/no-explicit-any */
import { useRef, useEffect, useMemo, useState } from 'react';
import { earlyOf, lifestyleAt } from '../metrics';
import { NEXT_YEAR } from '../defaults';
import { parseRead, readStored, writeStored } from '../storage';
import { FIEngine, usd1 } from '../fi';
import histCsv from './history.csv';
import refCsv from './capeRef.csv';
import {
  CapeRef, DEFAULT_W, GROUPS, Group, INPUT_META, Input, InputKey, KEYS, Outcome, Sim, Summary,
  computeToday, monthsBetween, parseCsv, similarity, summarize, toCapeRef, toHistory,
} from './model';
import './eras.css';

const KEY = 'fi-planner-eras';
type Saved = { w: Record<Group, number>; sharp: number; view: 'overall' | Group; weightOn: boolean; ov: Partial<Record<InputKey, number>>; ref: { month: string; cape: number; price: number } | null };
const DEF: Saved = { w: { ...DEFAULT_W }, sharp: 1, view: 'overall', weightOn: false, ov: {}, ref: null };

const embHist = toHistory(parseCsv(histCsv));
const embRef = toCapeRef(parseCsv(refCsv)[0])!;

function useSaved() {
  const [s, setS] = useState<Saved>(DEF);
  const [loaded, setLoaded] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const base = useRef<string | null>(null);
  useEffect(() => {
    (async () => {
      // Never write before the read settles, and never after a failed read (defaults must not replace stored values).
      const r = parseRead<any>(await readStored(KEY));
      if (r.status === 'error') { setBlocked(true); setLoaded(true); return; }
      const x = r.value;
      const v: Saved = x ? { ...DEF, ...x, w: { ...DEF.w, ...(x.w || {}) }, ov: x.ov || {} } : DEF;
      base.current = JSON.stringify(v);
      setS(v); setLoaded(true);
    })();
  }, []);
  useEffect(() => {
    if (!loaded || blocked) return;
    const txt = JSON.stringify(s);
    if (txt === base.current) return;
    const id = setTimeout(() => { writeStored(KEY, txt).then(ok => { if (ok) base.current = txt; }); }, 400);
    return () => clearTimeout(id);
  }, [s, loaded, blocked]);
  return [s, setS] as const;
}

export type Eras = ReturnType<typeof useEras>;

export function useEras(tape: any, eff: any, rules: any[], workIds: Set<string>, booted: boolean) {
  const [S, setS] = useSaved();

  const hist = embHist;
  const ref: CapeRef = S.ref ? { ...embRef, ref_month: S.ref.month, cape: S.ref.cape, sp500_price: S.ref.price, source: 'typed in page' } : embRef;
  const refLabel = S.ref ? `typed reference ${ref.ref_month}` : `built-in values ${ref.ref_month}`;

  const last = hist[hist.length - 1];
  const computed = useMemo(() => computeToday(ref, last, { sp: null, spLast: '', gs10: null, dgs10Last: null, cpi: null }, refLabel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(ref), last, refLabel]);
  const inputs: Record<InputKey, Input & { over?: boolean; computed: number }> = {} as any;
  KEYS.forEach(k => { const c = computed.inputs[k]; const o = S.ov[k]; inputs[k] = o != null && isFinite(o) ? { ...c, value: o, over: true, computed: c.value, source: 'your override' } : { ...c, computed: c.value }; });
  const today = Object.fromEntries(KEYS.map(k => [k, inputs[k].value])) as Record<InputKey, number>;
  const nowMonth = new Date().toISOString().slice(0, 7);
  const refAge = monthsBetween(ref.ref_month, nowMonth);

  const sims: Sim[] = useMemo(() => similarity(hist, today, S.w, S.sharp), [hist, JSON.stringify(today), JSON.stringify(S.w), S.sharp]);
  const simBy = useMemo(() => new Map(sims.map(s => [s.year, s])), [sims]);

  // One engine run with loop on, limited to starts whose early years are all real history.
  // Run after the main backtest commits, in its own task, so first load is not one long script.
  const [go, setGo] = useState(false);
  useEffect(() => { if (!booted || go) return; const id = setTimeout(() => setGo(true), 60); return () => clearTimeout(id); }, [booted, go]);
  const fy = eff.firstCalendarYear ?? NEXT_YEAR;
  const T = earlyOf(eff) - 1;
  const startMax = tape[tape.length - 1].year - T;
  const eng = useMemo(() => {
    if (!booted || !go) return { r: null as any, err: null as string | null };
    try { return { r: FIEngine.simulate(tape, { ...eff, loop: true, startYearMin: null, startYearMax: startMax }, rules), err: null }; }
    catch (e: any) { return { r: null, err: String(e?.message || e) }; }
  }, [tape, eff, rules, booted, go, startMax]);
  const outcomes: Outcome[] = useMemo(() => {
    if (!eng.r) return [];
    return eng.r.windows.map((w: any) => {
      let wy = 0, low = Infinity, lt = 0, sp = 0;
      for (let t = 0; t <= T; t++) {
        if ((w.detail?.[t]?.fired || []).some((id: string) => workIds.has(id))) wy++;
        if (w.real[t] < low) { low = w.real[t]; lt = t; }
        sp += lifestyleAt(w.detail?.[t]);
      }
      return { start: w.start, workYrs: wy, low, lowYear: fy + lt, bridgeSpend: sp / (T + 1), pot: w.real[T], potYear: fy + T };
    });
  }, [eng.r, workIds, T, fy]);
  const outBy = useMemo(() => new Map(outcomes.map(o => [o.start, o])), [outcomes]);

  const analogs = useMemo(() => sims.filter(s => outBy.has(s.year)).sort((a, b) => b.overall - a.overall), [sims, outBy]);
  const results: Summary[] = useMemo(() => {
    if (!outcomes.length) return [];
    const top10 = new Set(analogs.slice(0, 10).map(s => s.year));
    return [
      summarize(`Equal weight (all ${outcomes.length} starts ${outcomes[0].start}–${outcomes[outcomes.length - 1].start})`, outcomes, outcomes.map(() => 1)),
      summarize(`Similarity weight (starts ${hist[0].year}–${startMax})`, outcomes, outcomes.map(o => (simBy.get(o.start)?.overall ?? 0) / 100)),
      summarize('Top 10 matches, equal weight', outcomes, outcomes.map(o => (top10.has(o.start) ? 1 : 0))),
    ];
  }, [outcomes, analogs, simBy]);

  const weightOf = (start: number) => (simBy.get(start)?.overall ?? 0) / 100;
  const marketBlock = () => {
    const R = (v: number, d = 4) => (isFinite(v) ? +v.toFixed(d) : null);
    return {
      method: 'z-score each feature over the Shiller January history (population SD, log CAPE); group distance = mean squared z-difference; group similarity = 100·exp(-d/2); overall = 100·exp(-Σ w·d / 2); sharpness multiplies d. Outcomes: one engine run with loop on, starts through ' + startMax + '; early years = t 0..' + T + ` (${fy}–${fy + T}), real dollars.`,
      today: Object.fromEntries(KEYS.map(k => [k, { label: inputs[k].label, value: R(inputs[k].value, 5), computed: R(inputs[k].computed, 5), overridden: !!inputs[k].over, as_of: inputs[k].asOf, source: inputs[k].source, note: inputs[k].note || null }])),
      reference: { ...ref, age_months: refAge, label: refLabel },
      weights: S.w, sharpness: S.sharp, weight_header_by_similarity: S.weightOn,
      top_analogs: analogs.slice(0, 12).map(s => { const o = outBy.get(s.year)!; const h = hist.find(x => x.year === s.year)!; return { year: s.year, overall: R(s.overall, 1), ...Object.fromEntries(GROUPS.map(g => [g, R(s.g[g], 1)])), cape: h.cape, gs10: h.gs10, inflation: h.infl, early_work_years: o.workYrs, early_spend_avg: Math.round(o.bridgeSpend), early_low: Math.round(o.low), early_low_year: o.lowYear, early_end_pot: Math.round(o.pot) }; }),
      results: results.map(x => ({ ...x, shareWork: R(x.shareWork), avgWork: R(x.avgWork, 2), earlySpendP10: Math.round(x.spendP10), earlySpendP50: Math.round(x.spendP50), lowP10: Math.round(x.lowP10), lowMin: Math.round(x.lowMin), earlyEndP10: Math.round(x.potP10), earlyEndP50: Math.round(x.potP50), neff: R(x.neff, 1) })),
      early_spend_definition: 'core spend + rule extras, real, averaged over ' + fy + '–' + (fy + T) + '; low = min end-of-year real total over the same years',
    };
  };

  return { S, setS, hist, ref, refLabel, refAge, inputs, sims, simBy, outcomes, outBy, analogs, results, weightOf, marketBlock, engErr: eng.err, fy, T, startMax };
}

const fmt = (k: InputKey, v: number) => {
  if (!isFinite(v)) return '–';
  const m = INPUT_META[k];
  if (m.unit === 'x') return v.toFixed(2);
  if (m.unit === 'pts') return (v >= 0 ? '+' : '') + v.toFixed(2);
  if (m.unit === 'pctpts') return (v >= 0 ? '+' : '') + (v * 100).toFixed(2) + ' pts';
  return (v * m.scale).toFixed(2) + '%';
};
const colorFor = (s: number) => `hsl(${200 - 1.6 * s}, ${35 + 0.5 * s}%, ${22 + 0.42 * s}%)`;
const pct1 = (v: number) => (isFinite(v) ? (100 * v).toFixed(1) + '%' : '–');

export function ErasSection({ e, pickable, onPick }: { e: Eras; pickable: Set<number>; onPick: (y: number) => void }) {
  const { S, setS } = e;
  const [hover, setHover] = useState<{ y: number; x: number } | null>(null);
  const up = (fn: (s: Saved) => void) => setS(p => { const n = JSON.parse(JSON.stringify(p)); fn(n); return n; });
  const val = (s: Sim) => (S.view === 'overall' ? s.overall : s.g[S.view]);
  const hs = hover ? e.simBy.get(hover.y) : null;
  const hh = hover ? e.hist.find(x => x.year === hover.y) : null;
  const ho = hover ? e.outBy.get(hover.y) : null;
  return (
    <div className="er">
      <div className="fi-note">Compares today's market (valuation, 10-year bond yield, inflation, and 5-year stock momentum) to every historical January since 1881, then shows how your plan fared in the most similar past eras. Turn on weighting to tilt the top stats and charts toward those years.</div>
      {e.refAge > 12 && <div className="er-warn">The market inputs are {e.refAge} months old. Type current values under Override to refresh them.</div>}

      <div className="er-inputs">
        <table className="dm-table er-in">
          <thead><tr><th>Input today</th><th>Value</th><th>As of</th><th>Source</th><th>Override</th></tr></thead>
          <tbody>
            {KEYS.map(k => { const i = e.inputs[k]; return (
              <tr key={k} className={i.over ? 'over' : ''}>
                <td>{i.label}</td>
                <td className="dm-mono">{fmt(k, i.value)}{i.over && <span className="er-sub"> (computed {fmt(k, i.computed)})</span>}</td>
                <td className="dm-mono">{i.over ? '–' : i.asOf}</td>
                <td>{i.source}{i.note && <span className="er-sub"> · {i.note}</span>}</td>
                <td><OvInput k={k} v={e.S.ov[k]} set={v => up(s => { if (v == null) delete s.ov[k]; else s.ov[k] = v; })} /></td>
              </tr>); })}
          </tbody>
        </table>
        <div className="dm-caption">Built in from Robert Shiller's dataset ({e.refLabel}). Nothing here updates by itself: type today's value under Override if you want it current.</div>
      </div>

      <div className="er-knobs">
        {GROUPS.map(g => <label key={g} className="fi-inline"><span className="fi-lbl">{g} w</span>
          <input className="fi-num" type="number" step={0.05} min={0} style={{ width: 56 }} value={S.w[g]} onChange={x => up(s => { s.w[g] = Math.max(0, +x.target.value || 0); })} /></label>)}
        <label className="fi-inline"><span className="fi-lbl">sharpness</span>
          <input className="fi-num" type="number" step={0.1} min={0} style={{ width: 56 }} value={S.sharp} onChange={x => up(s => { s.sharp = Math.max(0, +x.target.value || 0); })} /></label>
        <button className="dm-button sm" onClick={() => up(s => { s.w = { ...DEFAULT_W }; s.sharp = 1; })}>Default weights</button>
        <label className="fi-chk"><input type="checkbox" checked={S.weightOn} onChange={x => up(s => { s.weightOn = x.target.checked; })} /> Weight header stats and bands by similarity</label>
      </div>

      <div className="er-strip-head">
        <div className="dm-segmented" role="group" aria-label="Similarity view">
          {(['overall', ...GROUPS] as const).map(v => <button key={v} aria-pressed={S.view === v} onClick={() => up(s => { s.view = v; })}>{v}</button>)}
        </div>
        <span className="dm-caption">one cell per January {e.hist[0].year}–{e.hist[e.hist.length - 1].year}; brighter = more like today · hatched = {e.fy}–{e.fy + e.T} not covered by history yet</span>
      </div>
      <div className="er-strip" onMouseLeave={() => setHover(null)}>
        {e.sims.map(s => (
          <div key={s.year} className={'er-cell' + (e.outBy.has(s.year) ? '' : ' none') + (pickable.has(s.year) ? ' pk' : '')} style={{ background: colorFor(val(s)) }}
            onMouseEnter={x => setHover({ y: s.year, x: (x.currentTarget as HTMLElement).offsetLeft })} onClick={() => pickable.has(s.year) && onPick(s.year)} />
        ))}
        {hover && hs && hh && (
          <div className="er-tip" style={{ left: Math.min(hover.x, 99999) }}>
            <b>{hover.y}</b> · overall {hs.overall.toFixed(1)}<br />
            {GROUPS.map(g => `${g} ${hs.g[g].toFixed(1)}`).join(' · ')}<br />
            CAPE {hh.cape.toFixed(1)} · ECY {(100 * hh.ecy).toFixed(2)}% · 10y {hh.gs10.toFixed(2)} ({hh.gs10c >= 0 ? '+' : ''}{hh.gs10c.toFixed(2)}) · infl {(100 * hh.infl).toFixed(1)}% ({hh.inflc >= 0 ? '+' : ''}{(100 * hh.inflc).toFixed(1)}) · 5y {(100 * hh.ret5).toFixed(1)}%<br />
            {ho ? `early years: ${ho.workYrs} full-time work yrs · spend avg ${usd1(ho.bridgeSpend)} · low ${usd1(ho.low)} (${ho.lowYear})` : `no outcome yet (start after ${e.startMax})`}
          </div>
        )}
      </div>
      <div className="er-axis">{[1881, 1900, 1920, 1940, 1960, 1980, 2000, 2026].map(y => <span key={y} style={{ left: `${(100 * (y - e.hist[0].year)) / (e.hist.length - 1)}%` }}>{y}</span>)}</div>

      {e.engErr && <div className="fi-err">Engine error: {e.engErr}</div>}
      <div className="er-tables">
        <div>
          <h3>12 closest start years</h3>
          <table className="dm-table er-an">
            <thead><tr>{([
              ['Start', 'Historical start year being compared with today. A trailing · means it has no full-length window, so you cannot pick it as the analog.'],
              ['Overall', 'Weighted similarity to today, 0–100. It combines the four group distances with the weights you set above. 100 = identical to today.'],
              ...GROUPS.map(g => [g, ({
                valuation: 'Valuation similarity, 0–100: how close that year’s CAPE (log) and excess CAPE yield were to today’s.',
                rates: 'Rates similarity, 0–100: how close the 10-year Treasury yield and its 3-year change were to today’s.',
                inflation: 'Inflation similarity, 0–100: how close year-over-year inflation and its 3-year change were to today’s.',
                momentum: 'Momentum similarity, 0–100: how close the prior 5-year real total stock return was to today’s.',
              } as Record<string, string>)[g]]),
              ['CAPE', 'Shiller cyclically adjusted P/E (price ÷ 10-year average real earnings) in that start year.'],
              ['10y', '10-year Treasury yield, in percent, in that start year.'],
              ['Infl', 'Year-over-year CPI inflation in that start year.'],
              ['FT work yrs', `Number of early years (${e.fy}–${e.fy + e.T}) in which a full-time work rule (label contains "job") fired when your plan runs on this historical sequence.`],
              ['Early spend avg', `Average yearly lifestyle spend (core + extras) over ${e.fy}–${e.fy + e.T}, in real dollars, on this sequence.`],
              ['Early low', `Lowest end-of-year real portfolio total during ${e.fy}–${e.fy + e.T}, with the year it happened.`],
            ] as [string, string][]).map(([k, tip], i, all) => (
              <th key={k}><span className={`er-th${i >= all.length - 3 ? ' r' : ''}`} tabIndex={0} aria-label={`${k}: ${tip}`}>{k}<span className="er-th-tip" role="tooltip">{tip}</span></span></th>
            ))}</tr></thead>
            <tbody>
              {e.analogs.slice(0, 12).map(s => { const o = e.outBy.get(s.year)!; const h = e.hist.find(x => x.year === s.year)!; const pk = pickable.has(s.year); return (
                <tr key={s.year} className={pk ? 'pk' : 'nopk'} onClick={() => pk && onPick(s.year)} title={pk ? 'Set as analog' : 'No full-length window for this start'} tabIndex={pk ? 0 : -1}
                  onKeyDown={x => { if (pk && (x.key === 'Enter' || x.key === ' ')) { x.preventDefault(); onPick(s.year); } }}>
                  <td>{s.year}{!pk && ' ·'}</td><td className="dm-mono">{s.overall.toFixed(1)}</td>{GROUPS.map(g => <td key={g} className="dm-mono">{s.g[g].toFixed(0)}</td>)}
                  <td className="dm-mono">{h.cape.toFixed(1)}</td><td className="dm-mono">{h.gs10.toFixed(2)}</td><td className="dm-mono">{(100 * h.infl).toFixed(1)}%</td>
                  <td className={o.workYrs ? 'work-c' : ''}>{o.workYrs}</td><td className="dm-mono">{usd1(o.bridgeSpend)}</td><td className="dm-mono">{usd1(o.low)} <span className="dm-caption">{o.lowYear}</span></td>
                </tr>); })}
            </tbody>
          </table>
          <div className="dm-caption">Click a row to set the analog (· = no full-length window yet). FT work yrs = early years {e.fy}–{e.fy + e.T} a full-time work rule fired (a rule with "job" in its label). Real dollars.</div>
        </div>
        <div>
          <h3>Early years, {e.fy}–{e.fy + e.T}</h3>
          <table className="dm-table er-res">
            <thead><tr><th>Weighting</th><th>Chance of full-time work</th><th>Avg FT work yrs</th><th>Early spend p10</th><th>Early spend p50</th><th>Low p10</th><th>Low min</th><th>Eff. N</th></tr></thead>
            <tbody>
              {e.results.map(x => <tr key={x.label}><td>{x.label}</td><td className="dm-mono">{pct1(x.shareWork)}</td><td className="dm-mono">{x.avgWork.toFixed(2)}</td><td className="dm-mono">{usd1(x.spendP10)}</td><td className="dm-mono">{usd1(x.spendP50)}</td><td className="dm-mono">{usd1(x.lowP10)}</td><td className="dm-mono">{usd1(x.lowMin)}{x.lowMinStart != null ? ` (${x.lowMinStart})` : ''}</td><td className="dm-mono">{x.neff.toFixed(1)}</td></tr>)}
            </tbody>
          </table>
          <div className="dm-caption">Weighted percentiles interpolate at each start's cumulative-weight midpoint. Eff. N = (Σw)² / Σw².</div>
        </div>
      </div>
    </div>
  );
}

function OvInput({ k, v, set }: { k: InputKey; v: number | undefined; set: (v: number | null) => void }) {
  const m = INPUT_META[k];
  const disp = v == null ? '' : String(+(v * (m.unit === 'x' || m.unit === 'pts' ? 1 : m.unit === 'pct' ? m.scale : 100)).toFixed(4));
  const [t, setT] = useState(disp);
  useEffect(() => setT(disp), [disp]);
  const commit = () => {
    if (t.trim() === '') return set(null);
    const n = +t; if (!isFinite(n)) return;
    set(m.unit === 'x' || m.unit === 'pts' ? n : m.unit === 'pct' ? n / m.scale : n / 100);
  };
  return <span className="fi-inline"><input className="fi-num" style={{ width: 64 }} aria-label={`override ${m.label}`} placeholder={m.unit === 'x' ? 'x' : m.unit === 'pts' ? 'pts' : '%'} value={t} onChange={x => setT(x.target.value)} onBlur={commit} onKeyDown={x => { if (x.key === 'Enter') commit(); }} />
    {v != null && <button className="dm-button sm" onClick={() => { setT(''); set(null); }}>×</button>}</span>;
}
