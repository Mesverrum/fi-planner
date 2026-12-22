import { useEffect, useRef, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import { area, line } from 'd3-shape';
import { usd100 } from './fi';

// One category line in the breakdown. kind tells where the money goes.
export type Cat = { key: string; label: string; kind: 'core' | 'gains' | 'withdrawal' | 'extra' | 'income' | 'bucket'; values: number[] };

const PALETTE: Record<Cat['kind'], string[]> = {
  core: ['#5fc9e0'],
  gains: ['#3d8fd1'],
  withdrawal: ['#e8a33d', '#d9783a', '#c9b14a', '#b8663e', '#e6c27a', '#a8823a', '#f0d08a', '#c55a2e'],
  extra: ['#c46fd8', '#9a5bd1', '#e08ad6'],
  income: ['#4ec27a', '#3aa88f', '#8fd16a', '#2f8f6a', '#b5e08a', '#5fbfb0'],
  bucket: ['#e5534b', '#c9405a'],
};
export function colorOf(cats: Cat[], c: Cat) {
  const same = cats.filter(x => x.kind === c.kind);
  const p = PALETTE[c.kind];
  return p[same.indexOf(c) % p.length];
}

const sum = (o: Record<string, number> | undefined) => Object.values(o || {}).reduce((a, b) => a + b, 0);

// Builds category series for one window from the engine's per-year detail (real dollars).
export function categories(win: any, settings: any, rules: any[], n: number, workIds?: Set<string>): Cat[] {
  const d: any[] = win?.detail || [];
  const lab = (rows: any[], id: string) => rows?.find((r: any) => r.id === id)?.label || id;
  const rlab = (id: string) => rules.find(r => r.id === id)?.label || id;
  const keys = (f: string) => { const s = new Set<string>(); d.forEach(x => Object.keys(x[f] || {}).forEach(k => s.add(k))); return [...s]; };
  const ser = (f: (x: any) => number) => Array.from({ length: n }, (_, t) => (d[t] ? f(d[t]) : 0));
  // Income rows and income rules both land in detail.incomes; a key that matches a rule id is rule income.
  const ilab = (id: string) => settings.incomes?.some((r: any) => r.id === id) ? lab(settings.incomes, id)
    : rules.some(r => r.id === id) ? (workIds?.has(id) ? 'Work: ' : 'Rule income: ') + rlab(id) : id;
  const coreAll = (x: any) => Math.max(0, x.core - sum(x.carved));
  const gainsOf = (x: any) => Math.min(coreAll(x), Math.max(0, x.gains || 0));
  const out: Cat[] = [{ key: 'core', label: 'Core spend (base strategy + rules)', kind: 'core', values: ser(x => coreAll(x) - gainsOf(x)) }];
  const g = ser(gainsOf);
  if (g.some(v => v > 0.5)) out.push({ key: 'gains', label: 'Gains-based spend (extras % of gains)', kind: 'gains', values: g });
  keys('withdrawals').forEach(k => out.push({ key: 'w:' + k, label: lab(settings.withdrawals, k), kind: 'withdrawal', values: ser(x => x.withdrawals?.[k] || 0) }));
  keys('extras').forEach(k => out.push({ key: 'x:' + k, label: (workIds?.has(k) ? 'Work-funded spend: ' : 'Rule: ') + rlab(k), kind: 'extra', values: ser(x => x.extras?.[k] || 0) }));
  keys('incomes').forEach(k => out.push({ key: 'i:' + k, label: ilab(k), kind: 'income', values: ser(x => x.incomes?.[k] || 0) }));
  return out;
}
export const spendCats = (c: Cat[]) => c.filter(x => x.kind !== 'income' && x.kind !== 'bucket');
export const incomeCats = (c: Cat[]) => c.filter(x => x.kind === 'income');
export const totalAt = (c: Cat[], t: number) => c.reduce((a, x) => a + (x.values[t] || 0), 0);

// Stacked area of spend categories above zero and income sources below zero, with the net draw line.
export function StackChart({ title, cats, firstYear, startAge, marks, work }: { title: string; cats: Cat[]; firstYear: number; startAge: number; marks?: ('forced' | 'broke' | null)[] | null; work?: ('casual' | 'ft' | null)[] | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(e => setW(Math.max(280, e[0].contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const n = cats[0]?.values.length || 0;
  const sp = spendCats(cats), inc = incomeCats(cats);
  const idx = Array.from({ length: n }, (_, i) => i);
  const top = idx.map(t => totalAt(sp, t)), bot = idx.map(t => totalAt(inc, t));
  const net = idx.map(t => top[t] - bot[t]);
  const ymax = Math.max(1, ...top), ymin = Math.min(0, ...bot.map(v => -v), ...net);
  const h = 240, m = { l: 62, r: 10, t: 8, b: 28 };
  const x = scaleLinear().domain([0, Math.max(1, n - 1)]).range([m.l, w - m.r]);
  const y = scaleLinear().domain([ymin * 1.05, ymax * 1.05]).range([h - m.b, m.t]).nice();
  const layers: { c: Cat; d: string }[] = [];
  const stack = (list: Cat[], sign: 1 | -1) => {
    const acc = new Array(n).fill(0);
    list.forEach(c => {
      const lo = acc.slice();
      idx.forEach(t => { acc[t] += c.values[t] || 0; });
      const hi = acc.slice();
      layers.push({ c, d: area<number>().x(i => x(i)).y0(i => y(sign * lo[i])).y1(i => y(sign * hi[i]))(idx) || '' });
    });
  };
  stack(sp, 1); stack(inc, -1);
  const netD = line<number>().x(i => x(i)).y(i => y(net[i]))(idx) || '';
  const ticksX = x.ticks(Math.min(10, Math.floor(w / 70))).filter(t => Number.isInteger(t));
  const fmt = (t: number) => usd100(t).replace(/,000$/, 'k').replace(/,(\d)00$/, '.$1k');
  return (
    <div className="fi-chart" ref={ref}>
      <div className="fi-chart-head">
        <strong>{title}</strong>
        <span className="dm-legend">
          {cats.map(c => <span key={c.key}><i className="sw" style={{ background: colorOf(cats, c) }} />{c.label}</span>)}
          <span><i className="sw sw-net" />net draw from portfolio</span>
          <span><i className="sw sw-ext" />spend high / low</span>
        </span>
      </div>
      <div className="dm-chart" style={{ position: 'relative' }}>
        <svg width={w} height={h} role="img" aria-label={`${title}: spending by category above zero, income below`} style={{ touchAction: 'pan-y' }}
          onPointerLeave={e => { if (e.pointerType === 'mouse') setHover(null); }}
          onPointerDown={e => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(x.invert(e.clientX - r.left))))); }}
          onPointerMove={e => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(x.invert(e.clientX - r.left))))); }}>
          {y.ticks(5).map(t => (
            <g key={t}>
              <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} className={t === 0 ? 'grid zero' : 'grid'} />
              <text x={m.l - 6} y={y(t)} dy="0.32em" textAnchor="end">{fmt(t)}</text>
            </g>
          ))}
          {ticksX.map(t => <text key={t} x={x(t)} y={h - 4} textAnchor="middle">{firstYear + t}</text>)}
          {work && (() => { const step = n > 1 ? x(1) - x(0) : 10; return work.map((k, t) => k && (
            <g key={'w' + t} className={'ann ann-work-' + k}>
              <rect x={x(t) - step / 2} width={step} y={m.t} height={h - m.b - m.t} />
              <line x1={x(t)} x2={x(t)} y1={m.t} y2={h - m.b} />
              <path d={`M${x(t) - 4},${m.t} L${x(t) + 4},${m.t} L${x(t)},${m.t + 6} Z`} />
            </g>)); })()}
          {marks && marks.map((mk, t) => mk && <line key={'m' + t} x1={x(t)} x2={x(t)} y1={m.t} y2={h - m.b} className={'ann-line ann-' + mk} />)}
          {layers.map(L => <path key={L.c.key} d={L.d} fill={colorOf(cats, L.c)} fillOpacity={L.c.kind === 'income' ? 0.55 : 0.7} />)}
          <path d={netD} className="l-net" />
          {(() => {
            // High/low markers on total spend (top of the stack), like the Personal spend chart.
            let hi = -1, lo = -1;
            top.forEach((v, i) => { if (!isFinite(v)) return; if (hi < 0 || v > top[hi]) hi = i; if (lo < 0 || v < top[lo]) lo = i; });
            const mk = (i: number, kind: 'hi' | 'lo') => {
              const px = x(i), py = y(top[i]);
              const anchor = px > w - 120 ? 'end' : px < m.l + 60 ? 'start' : 'middle';
              const ty = kind === 'hi' ? Math.max(m.t + 10, py - 8) : Math.max(m.t + 10, py - 8);
              return <g key={kind} className={'ext ext-' + kind}><circle cx={px} cy={py} r={4} /><text x={px} y={ty} textAnchor={anchor}>{`${kind === 'hi' ? 'high' : 'low'} ${usd100(top[i])} · ${firstYear + i}`}</text></g>;
            };
            return hi < 0 ? null : <>{mk(hi, 'hi')}{lo !== hi && mk(lo, 'lo')}</>;
          })()}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={m.t} y2={h - m.b} className="cursor" />}
        </svg>
        {hover != null && (
          <div className="fi-tip wide" style={{ left: Math.max(0, Math.min(x(hover) + 10, w - 260)) }}>
            <div><b>{firstYear + hover}</b> · age {startAge + hover} · yr {hover + 1}</div>
            {sp.filter(c => c.values[hover]).map(c => <div key={c.key}><i className="sw" style={{ background: colorOf(cats, c) }} />{c.label}: {usd100(c.values[hover])}</div>)}
            <div className="tip-sum">spend total {usd100(top[hover])}</div>
            {inc.filter(c => c.values[hover]).map(c => <div key={c.key}><i className="sw" style={{ background: colorOf(cats, c) }} />{c.label}: −{usd100(c.values[hover])}</div>)}
            <div className="tip-sum">net draw {usd100(net[hover])}</div>
            {work?.[hover] === 'casual' && <div className="ann-t work-casual">▬ casual work this year</div>}
            {work?.[hover] === 'ft' && <div className="ann-t work-ft">▮ full-time job this year</div>}
            {marks?.[hover] === 'forced' && <div className="ann-t forced">▲ forced to the floor this year</div>}
            {marks?.[hover] === 'broke' && <div className="ann-t broke">✕ broke this year</div>}
          </div>
        )}
      </div>
      <div className="dm-caption">Real dollars. Spending stacks above zero, income stacks below. The line is spend minus income, which is what the portfolio pays (a negative value means income covered everything).</div>
    </div>
  );
}
