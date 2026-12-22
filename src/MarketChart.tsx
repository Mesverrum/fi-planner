import { useEffect, useRef, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import { line } from 'd3-shape';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Props = {
  win: any;          // engine window (start, detail[].ret)
  tape: any[];       // market tape rows {year, stocks, bonds, cpiStart, cpiEnd}
  n: number;
  loop: boolean;
  firstYear: number;
  startAge: number;
  mode: 'real' | 'nominal';
};

const SERIES = [
  { k: 'stocks', label: 'Stocks', color: '#3f8cff' },
  { k: 'bonds', label: 'Bonds', color: '#9a6bff' },
  { k: 'cpi', label: 'Inflation', color: '#e5534b' },
  { k: 'port', label: 'Portfolio', color: '#f2a33a' },
] as const;
type K = typeof SERIES[number]['k'];

const fmt = (v: number | null | undefined) => (v == null || !isFinite(v) ? '–' : (v >= 0 ? '+' : '') + v.toFixed(1) + '%');

export function MarketChart({ win, tape, n, loop, firstYear, startAge, mode }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  const [on, setOn] = useState<Record<K, boolean>>({ stocks: true, bonds: true, cpi: true, port: true });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(e => setW(Math.max(280, e[0].contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  // Market rows for this window; with loop on, wrap around the tape like the engine does.
  const first = tape[0].year, len = tape.length;
  const rows = Array.from({ length: n }, (_, t) => {
    const y = win.start + t;
    const m = loop ? tape[(((y - first) % len) + len) % len] : tape.find((r: any) => r.year === y);
    if (!m) return null;
    const infl = m.cpiEnd / m.cpiStart - 1;
    const real = (r: number) => (mode === 'real' ? (1 + r) / (1 + infl) - 1 : r);
    const pr = win.detail?.[t]?.ret;
    const port = pr == null || !isFinite(pr) ? null : real(pr / 100) * 100;
    return { mkt: m.year, stocks: real(m.stocks) * 100, bonds: real(m.bonds) * 100, cpi: infl * 100, port };
  });
  const val = (r: any, k: K): number | null => (r ? r[k] : null);

  const h = 206, mg = { l: 46, r: 10, t: 8, b: 28 };
  let lo = 0, hi = 0;
  rows.forEach(r => SERIES.forEach(S => { const v = val(r, S.k); if (on[S.k] && v != null && isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }));
  if (hi - lo < 1) hi = lo + 1;
  const x = scaleLinear().domain([0, Math.max(1, n - 1)]).range([mg.l, w - mg.r]);
  const y = scaleLinear().domain([lo, hi]).range([h - mg.b, mg.t]).nice();
  const ticksX = x.ticks(Math.min(10, Math.floor(w / 70))).filter(t => Number.isInteger(t));
  const path = (k: K) => line<number>().defined(i => val(rows[i], k) != null).x(i => x(i)).y(i => y(val(rows[i], k) as number))(rows.map((_, i) => i)) || '';
  const pick = hover ?? 0;
  const cur = rows[pick];
  const pos = (i: number, e: React.PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.round(x.invert(e.clientX - b.left)) + i));
  };

  return (
    <div className="fi-chart fi-mkt" ref={ref}>
      <div className="fi-chart-head">
        <strong>Market by year ({mode}) · {win.start} start</strong>
        <span className="dm-legend">
          {SERIES.map(S => (
            <button key={S.k} className={'fi-mkt-key' + (on[S.k] ? '' : ' off')} aria-pressed={on[S.k]} onClick={() => setOn(p => ({ ...p, [S.k]: !p[S.k] }))}>
              <i className="sw" style={{ background: S.color, height: 3 }} />{S.label}
            </button>
          ))}
        </span>
      </div>
      <div className="dm-chart" style={{ position: 'relative' }}>
        <svg width={w} height={h} role="img" aria-label={`Annual stock, bond, inflation and portfolio returns for the ${win.start} start`}
          style={{ touchAction: 'pan-y' }}
          onPointerLeave={e => { if (e.pointerType === 'mouse') setHover(null); }}
          onPointerDown={e => setHover(pos(0, e))}
          onPointerMove={e => setHover(pos(0, e))}>
          {y.ticks(5).map(t => (
            <g key={t}>
              <line x1={mg.l} x2={w - mg.r} y1={y(t)} y2={y(t)} className="grid" style={t === 0 ? { stroke: 'var(--muted)' } : undefined} />
              <text x={mg.l - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}%</text>
            </g>
          ))}
          {ticksX.map(t => <text key={t} x={x(t)} y={h - 4} textAnchor="middle">{firstYear + t}</text>)}
          {SERIES.filter(S => on[S.k]).map(S => (
            <path key={S.k} d={path(S.k)} fill="none" stroke={S.color} strokeWidth={S.k === 'port' ? 2.2 : 1.5} strokeDasharray={S.k === 'cpi' ? '4 3' : undefined} />
          ))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={mg.t} y2={h - mg.b} className="cursor" />}
        </svg>
      </div>
      {/* Readout under the chart: values for the hovered year (first year when idle). */}
      <div className="fi-mkt-read dm-mono" aria-live="polite">
        <span><b>{firstYear + pick}</b> · age {startAge + pick} · market {cur?.mkt ?? '–'}</span>
        {SERIES.map(S => <span key={S.k}><i className="sw" style={{ background: S.color, height: 3 }} />{S.label} {fmt(val(cur, S.k))}</span>)}
      </div>
      <div className="dm-caption">
        {mode === 'real' ? 'Stock, bond and portfolio returns are after inflation.' : 'Nominal returns, before inflation.'} Portfolio = your actual mix after fees. Hover or tap a year.
      </div>
    </div>
  );
}
