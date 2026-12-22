import { useEffect, useRef, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import { area, line } from 'd3-shape';
import { Distro, usd100 } from './fi';

type Props = {
  title: string;
  bands: Distro[];
  analog: number[] | null;
  analogLabel: string;
  firstYear: number;
  startAge: number;
  note?: string;
  marks?: ('forced' | 'broke' | null)[] | null;
  extremes?: boolean;
  lines?: { label: string; values: number[]; color: string; dash?: boolean }[];
  work?: ('casual' | 'ft' | null)[] | null;
  points?: { i: number; v: number; label: string }[];
  pointsLabel?: string;
};

export function BandChart({ title, bands, analog, analogLabel, firstYear, startAge, note, marks, extremes, lines, work, points, pointsLabel }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(e => setW(Math.max(280, e[0].contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const h = 206, m = { l: 62, r: 10, t: 8, b: 28 };
  const n = bands.length;
  // With a specific start year selected, percentile bands don't apply; show only that scenario.
  const showBands = !analog;
  let ymax = 0;
  if (showBands) bands.forEach(b => { ymax = Math.max(ymax, b.p90); });
  if (analog) analog.forEach(v => { if (isFinite(v)) ymax = Math.max(ymax, v); });
  (lines || []).forEach(L => L.values.forEach(v => { if (isFinite(v)) ymax = Math.max(ymax, v); }));
  (points || []).forEach(P => { if (isFinite(P.v)) ymax = Math.max(ymax, P.v); });
  if (ymax <= 0) ymax = 1;
  const x = scaleLinear().domain([0, Math.max(1, n - 1)]).range([m.l, w - m.r]);
  const y = scaleLinear().domain([0, ymax * 1.05]).range([h - m.b, m.t]).nice();
  const idx = bands.map((_, i) => i);
  const band = (lo: keyof Distro, hi: keyof Distro) =>
    area<number>().x(i => x(i)).y0(i => y(bands[i][lo])).y1(i => y(bands[i][hi]))(idx) || '';
  const med = line<number>().x(i => x(i)).y(i => y(bands[i].p50))(idx) || '';
  const an = analog ? line<number>().x(i => x(i)).y(i => y(analog[i] ?? 0))(idx) || '' : '';
  const ticksX = x.ticks(Math.min(10, Math.floor(w / 70))).filter(t => Number.isInteger(t));
  let lo = -1, hi = -1;
  if (extremes && analog) analog.forEach((v, i) => {
    if (i >= n || !isFinite(v)) return;
    if (lo < 0 || v < analog[lo]) lo = i;
    if (hi < 0 || v > analog[hi]) hi = i;
  });
  const ext = (i: number, kind: 'lo' | 'hi') => {
    const px = x(i), py = y(analog![i]);
    const lbl = `${kind === 'lo' ? 'low' : 'high'} ${usd100(analog![i])} · ${firstYear + i}`;
    const anchor = px > w - 120 ? 'end' : px < m.l + 60 ? 'start' : 'middle';
    const ty = kind === 'hi' ? Math.max(m.t + 10, py - 8) : Math.min(h - m.b - 4, py + 15);
    return (
      <g key={kind} className={'ext ext-' + kind}>
        <circle cx={px} cy={py} r={4} />
        <text x={px} y={ty} textAnchor={anchor}>{lbl}</text>
      </g>
    );
  };
  const hb = hover != null ? bands[hover] : null;

  return (
    <div className="fi-chart" ref={ref}>
      <div className="fi-chart-head">
        <strong>{title}</strong>
        <span className="dm-legend">
          {showBands && <><span><i className="sw sw-outer" />p10–p90</span>
          <span><i className="sw sw-inner" />p25–p75</span>
          <span><i className="sw sw-med" />median</span></>}
          {analog && <span><i className="sw sw-an" />{analogLabel}</span>}
          {(lines || []).map(L => <span key={L.label}><i className="sw" style={{ background: L.color, height: 2 }} />{L.label}</span>)}
          {points?.length ? <span><i className="sw sw-act" />{pointsLabel || 'actual'}</span> : null}
          {hi >= 0 && <span><i className="sw sw-ext" />low / high</span>}
          {marks?.some(x => x === 'forced') && <span><i className="sw sw-forced" />floor</span>}
          {marks?.some(x => x === 'broke') && <span><i className="sw sw-broke" />broke</span>}
          {work?.some(x => x === 'casual') && <span><i className="sw sw-work-casual" />casual work</span>}
          {work?.some(x => x === 'ft') && <span><i className="sw sw-work-ft" />full-time job</span>}
        </span>
      </div>
      <div className="dm-chart" style={{ position: 'relative' }}>
        <svg width={w} height={h} role="img" aria-label={showBands ? `${title} percentile bands by calendar year` : `${title} for ${analogLabel} by calendar year`}
          style={{ touchAction: 'pan-y' }}
          onPointerLeave={e => { if (e.pointerType === 'mouse') setHover(null); }}
          onPointerDown={e => {
            const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            setHover(Math.max(0, Math.min(n - 1, Math.round(x.invert(e.clientX - r.left)))));
          }}
          onPointerMove={e => {
            const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const i = Math.round(x.invert(e.clientX - r.left));
            setHover(Math.max(0, Math.min(n - 1, i)));
          }}>
          {y.ticks(4).map(t => (
            <g key={t}>
              <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} className="grid" />
              <text x={m.l - 6} y={y(t)} dy="0.32em" textAnchor="end">{usd100(t).replace(/,000$/, 'k').replace(/,(\d)00$/, '.$1k')}</text>
            </g>
          ))}
          {ticksX.map(t => (
            <text key={t} x={x(t)} y={h - 4} textAnchor="middle">{firstYear + t}</text>
          ))}
          {marks && (() => {
            const step = n > 1 ? x(1) - x(0) : 10;
            return marks.map((mk, t) => mk && (
              <g key={'m' + t} className={'ann ann-' + mk}>
                <rect x={x(t) - step / 2} width={step} y={m.t} height={h - m.b - m.t} />
                <line x1={x(t)} x2={x(t)} y1={m.t} y2={h - m.b} />
                <path d={`M${x(t) - 4},${h - m.b + 7} L${x(t) + 4},${h - m.b + 7} L${x(t)},${h - m.b + 1} Z`} />
              </g>
            ));
          })()}
          {work && (() => {
            const step = n > 1 ? x(1) - x(0) : 10;
            // Strip along the top edge: casual work is a thin amber bar, full-time is a thicker red bar.
            // Full-height annotation band per work year; triangle at the top so it doesn't collide with floor/broke markers.
            return work.map((k, t) => k && (
              <g key={'w' + t} className={'ann ann-work-' + k}>
                <rect x={x(t) - step / 2} width={step} y={m.t} height={h - m.b - m.t} />
                <line x1={x(t)} x2={x(t)} y1={m.t} y2={h - m.b} />
                <path d={`M${x(t) - 4},${m.t} L${x(t) + 4},${m.t} L${x(t)},${m.t + 6} Z`} />
              </g>
            ));
          })()}
          {showBands && <><path d={band('p10', 'p90')} className="b-outer" />
          <path d={band('p25', 'p75')} className="b-inner" />
          <path d={med} className="l-med" /></>}
          {an && <path d={an} className="l-an" />}
          {(lines || []).map(L => <path key={L.label} d={line<number>().x(i => x(i)).y(i => y(L.values[i] ?? 0))(idx) || ''} fill="none" stroke={L.color} strokeWidth={1.6} strokeDasharray={L.dash ? '4 3' : undefined} />)}
          {points?.length ? <g className="act">
            <path d={line<{ i: number; v: number }>().x(P => x(P.i)).y(P => y(P.v))(points) || ''} />
            {points.map((P, k) => <circle key={k} cx={x(P.i)} cy={y(P.v)} r={3.5}><title>{P.label}</title></circle>)}
          </g> : null}
          {hi >= 0 && ext(hi, 'hi')}
          {lo >= 0 && lo !== hi && ext(lo, 'lo')}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={m.t} y2={h - m.b} className="cursor" />}
        </svg>
        {hb && hover != null && (
          <div className="fi-tip" style={{ left: Math.max(0, Math.min(x(hover) + 10, w - 200)) }}>
            <div><b>{firstYear + hover}</b> · age {startAge + hover} · yr {hover + 1}</div>
            {showBands && <><div>min {usd100(hb.min)} · max {usd100(hb.max)}</div>
            <div>mean {usd100(hb.mean)} · median {usd100(hb.p50)}</div></>}
            {analog && <div className="an">{analogLabel}: {usd100(analog[hover])}</div>}
            {(lines || []).filter(L => Math.abs(L.values[hover] ?? 0) > 0.5).map(L => <div key={L.label} style={{ color: L.color }}>{L.label}: {usd100(L.values[hover] ?? 0)}</div>)}
            {hover === hi && <div className="ann-t ext-hi">● highest {analogLabel} value</div>}
            {hover === lo && lo !== hi && <div className="ann-t ext-lo">● lowest {analogLabel} value</div>}
            {marks?.[hover] === 'forced' && <div className="ann-t forced">▲ forced to the floor this year</div>}
            {work?.[hover] === 'casual' && <div className="ann-t work-casual">▬ casual work this year</div>}
            {work?.[hover] === 'ft' && <div className="ann-t work-ft">▮ full-time job this year</div>}
            {marks?.[hover] === 'broke' && <div className="ann-t broke">✕ broke this year</div>}
          </div>
        )}
      </div>
      {note && <div className="dm-caption">{note}</div>}
    </div>
  );
}
