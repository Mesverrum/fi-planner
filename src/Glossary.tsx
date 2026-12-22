/* Page-wide glossary tooltips. Any header, stat label, form label or term whose text matches an entry
   gets a dotted underline and shows its definition on hover or keyboard focus. Reporting text only. */
import { useEffect, useState } from 'react';
import './glossary.css';

type Entry = { m: string | RegExp; d: string; ctx?: string };

const EARLY = 'early years (the length is set under Portfolio)';
const PERSONAL = 'Personal spend = the strategy’s core spend + withdrawal rows (mortgage, taxes, …) + rule extras. It excludes gifts/buckets and is not reduced by income rows.';
const LIFESTYLE = 'Lifestyle spend = core spend + rule extras. It excludes withdrawal rows (mortgage, taxes, …) and gifts/buckets.';

const G: Entry[] = [
  // Top stats
  { m: /^Median annual spend/, d: `Median of every year’s personal spend across the selected window(s). ${PERSONAL}` },
  { m: /^Avg annual spend/, d: `Average of every year’s personal spend across the selected window(s). ${PERSONAL}` },
  { m: /^Avg lifetime spend/, d: `Total personal spend over the whole plan, averaged per window. ${PERSONAL}` },
  { m: /^Failure( \(similarity-weighted\))?$/, d: 'A window fails (“broke”) when the portfolio cannot fund a year’s net draw (spend + withdrawals + extras − income). Weighted = share of windows weighted by similarity to today.', ctx: '.fi-stat' },
  { m: /^Years forced to floor/, d: 'Runway only: years where stocks were down and the cash buffer could not cover the full spend, so spending dropped to the floor amount. Withdrawal rows are still paid in full.' },
  { m: /^Years with work income/, d: 'Years in which any work rule (casual or full-time) fired. Counted once per year, out of all window-years.' },
  { m: /^Work income, cumulative/, d: 'Total income from work rules over the whole plan, real dollars. It lowers what the portfolio has to pay.' },
  { m: /^Avg lifetime gifts/, d: 'Total sent to gift/bucket rules over the whole plan, averaged per window. Gifts are not counted in spend figures.' },
  { m: /^Lifestyle spend \/ yr/, d: `Each window's average yearly lifestyle spend; the headline is the median window (p10 = 10th-percentile window). ${LIFESTYLE}` },
  { m: /^Low water/, d: 'Lowest end-of-year real portfolio total in a window (includes runway cash). All windows: p10 of each window’s low; min = the worst single window.' },
  { m: /^Left unspent at \d+/, d: 'Real portfolio total at the end of the last year: median window, with p10. Includes runway cash; excludes money already given as gifts.' },
  // Windows table
  { m: 'Broke yr', d: 'Calendar year the money ran out in this window (blank = never).' },
  { m: 'Held yrs', d: 'Years where the full planned spend was paid (not forced to floor, not broke).' },
  { m: 'Forced yrs', d: 'Years spending dropped to the runway floor because stocks were down and cash ran short.' },
  { m: 'Work yrs', d: 'Years in this window where any work rule fired (casual or full-time).', ctx: '#windows-table' },
  { m: 'FT yrs', d: 'Years where a full-time work rule fired: a rule whose label contains the word "job".' },
  { m: /^Work income/, d: 'Income from work rules over the window, real dollars.', ctx: '#windows-table' },
  { m: 'Spend min', d: `Lowest single-year personal spend in this window. ${PERSONAL}` },
  { m: 'Spend median', d: `Median single-year personal spend in this window. ${PERSONAL}` },
  { m: 'Spend max', d: `Highest single-year personal spend in this window. ${PERSONAL}` },
  { m: 'Spend avg', d: `Average yearly lifestyle spend in this window. ${LIFESTYLE}`, ctx: '#windows-table' },
  { m: 'Spend + gifts avg', d: 'Average yearly lifestyle spend plus gifts/buckets. Still excludes withdrawal rows.' },
  { m: /^Early spend avg/, d: `Average yearly lifestyle spend during the ${EARLY}. ${LIFESTYLE}` },
  { m: 'Low water', d: 'Lowest end-of-year real portfolio total, with calendar year and age.', ctx: '#windows-table' },
  { m: 'Ending', d: 'Portfolio total at the end of the plan (in the dollars mode shown).' },
  { m: / total$/, d: 'Total sent to this gift/bucket over the whole plan, real dollars. Not counted as spend.', ctx: '#windows-table' },
  { m: 'Core med', d: 'Median yearly core spend (strategy amount after rules, minus carved buckets). Excludes withdrawal rows and extras.' },
  { m: 'Withdrawals med', d: 'Median yearly total of withdrawal rows (mortgage, taxes, …), real.' },
  { m: 'Rule extras med', d: 'Median yearly extra spend added by rules (e.g. “spend $40k more”), real.' },
  { m: 'Income med', d: 'Median yearly income rows (Social Security, rent, …), real. Income reduces the draw, not the spend.' },
  { m: 'Net draw med', d: 'Median yearly amount taken from the portfolio = core + withdrawals + extras − income.' },
  // Year-by-year table
  { m: 'Market', d: 'Historical year whose market returns and inflation are used for this plan year.' },
  { m: 'Spend', d: PERSONAL, ctx: '.fi-scroll' },
  { m: 'Portfolio', d: 'End-of-year portfolio total, including runway cash.', ctx: '.fi-scroll' },
  { m: /^Runway/, d: 'Cash buffer balance (real). It pays spending in down-stock years so stocks are not sold low.', ctx: 'th' },
  // Before you retire
  { m: 'Last day', d: 'Last day of work being tested.' },
  { m: 'First year', d: 'Year the withdrawals start: the January after the last day of work.' },
  { m: 'Start value', d: 'Portfolio when withdrawals start: today plus savings and growth, minus living costs until January.' },
  { m: 'Never broke', d: 'Windows where the money lasted the whole plan, out of all windows.' },
  { m: 'Broke', d: 'Windows where the money ran out.', ctx: 'th' },
  { m: 'Median end', d: 'Median real portfolio at the end of the plan across windows.' },
  // Markets like today
  { m: 'Weighting', d: 'How windows are combined: equal weight, by similarity to today, or only the top 10 matches.' },
  { m: 'Early spend p10', d: `10th-percentile window of average lifestyle spend in the ${EARLY}. ${LIFESTYLE}` },
  { m: 'Early spend p50', d: `Median window of average lifestyle spend in the ${EARLY}. ${LIFESTYLE}` },
  { m: 'Low p10', d: 'Lowest real portfolio during the early years: 10th-percentile window.' },
  { m: 'Low min', d: 'Lowest real portfolio during the early years in any window, with its start year.' },
  { m: 'Eff. N', d: 'Effective number of windows after weighting (1/Σw²). Low = the result rests on few windows.' },
  { m: 'Input today', d: 'Market measures used to find similar historical years. Type an override to update one.' },
];

const SEL = 'th, .fi-stat .lbl, dt, .fi-sort';
const norm = (s: string) => s.replace(/[▲▼]/g, '').replace(/\s+/g, ' ').trim();
const strip = (s: string) => s.replace(/ \((real|nominal|weighted)\)$/, '');

function lookup(el: Element): string | null {
  const t = norm(el.textContent || '');
  if (!t || t.length > 60) return null;
  for (const e of G) {
    if (e.ctx && !el.closest(e.ctx)) continue;
    const ok = typeof e.m === 'string' ? (t === e.m || strip(t) === e.m) : (e.m.test(t) || e.m.test(strip(t)));
    if (ok) return e.d;
  }
  return null;
}

function tag(root: ParentNode) {
  root.querySelectorAll(SEL).forEach(el => {
    if (el.closest('.er-th') || el.querySelector('.er-th') || el.closest('.gl-tip')) return;
    const target = (el.tagName === 'TH' && el.querySelector('.fi-sort')) ? null : el; // sortable header: tag the button
    if (!target) return;
    const d = lookup(target);
    const cur = (target as HTMLElement).dataset.gl;
    if (d && cur !== d) {
      (target as HTMLElement).dataset.gl = d;
      target.classList.add('gl-term');
      if (!(target as HTMLElement).hasAttribute('tabindex') && target.tagName !== 'BUTTON') (target as HTMLElement).tabIndex = 0;
    } else if (!d && cur) {
      delete (target as HTMLElement).dataset.gl;
      target.classList.remove('gl-term');
    }
  });
}

export function GlossaryLayer() {
  const [tip, setTip] = useState<{ d: string; x: number; y: number; up: boolean } | null>(null);
  useEffect(() => {
    let raf = 0;
    const run = () => { raf = 0; tag(document); };
    run();
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(run); });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    const show = (ev: Event) => {
      const el = (ev.target as Element)?.closest?.('[data-gl]') as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const up = r.bottom + 140 > window.innerHeight;
      setTip({ d: el.dataset.gl!, x: Math.max(8, Math.min(r.left, window.innerWidth - 288)), y: up ? r.top - 6 : r.bottom + 6, up });
    };
    const hide = (ev: Event) => { if ((ev.target as Element)?.closest?.('[data-gl]')) setTip(null); };
    document.addEventListener('mouseover', show); document.addEventListener('focusin', show);
    document.addEventListener('mouseout', hide); document.addEventListener('focusout', hide);
    window.addEventListener('scroll', () => setTip(null), { passive: true, capture: true });
    return () => { mo.disconnect(); document.removeEventListener('mouseover', show); document.removeEventListener('focusin', show); document.removeEventListener('mouseout', hide); document.removeEventListener('focusout', hide); };
  }, []);
  if (!tip) return null;
  return <div className="gl-tip" role="tooltip" style={{ left: tip.x, top: tip.y, transform: tip.up ? 'translateY(-100%)' : undefined }}>{tip.d}</div>;
}
