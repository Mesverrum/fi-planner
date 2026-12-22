/* Years between today and the first withdrawal: keep saving until a stop date, then live off the pot until January. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useDeferredValue, useMemo } from 'react';
import { FIEngine, usd1, usd100 } from './fi';
import { Chk, Field, Num } from './Editors';
import { PREWORK_DEFAULT, PreWork, applyPrework, preworkEffect } from './defaults';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const label = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function PreWorkPanel({ settings, setPw, tape, rules }: { settings: any; setPw: (fn: (p: PreWork) => void) => void; tape: any; rules: any[] }) {
  const pw: PreWork = { ...PREWORK_DEFAULT, ...(settings.prework || {}) };
  const sD = useDeferredValue(settings), rD = useDeferredValue(rules);
  const rows = useMemo(() => {
    const p: PreWork = { ...PREWORK_DEFAULT, ...(sD.prework || {}) };
    if (!p.on) return [];
    const y0 = +p.asOf.slice(0, 4);
    const chosen = p.stop < p.asOf ? p.asOf : p.stop;
    const stops = [...new Set([p.asOf, ...Array.from({ length: 8 }, (_, i) => `${y0 + i}-12-31`), chosen])].filter(d => d >= p.asOf).sort();
    return stops.map(stop => {
      const s = applyPrework(sD, stop);
      return { stop, s, st: FIEngine.simulate(tape, s, rD).stats };
    });
  }, [sD, rD, tape]);
  const e = preworkEffect(settings.initial, pw, pw.stop);
  const eff = applyPrework(settings);
  return (
    <div className="fi-prework">
      <div className="fi-pw-knobs">
        <Chk label="I'm still working" value={pw.on} onChange={v => setPw(p => { p.on = v; })} />
        {pw.on && <>
          <Field label="Last day of work"><input type="date" className="fi-sel" value={pw.stop} min={pw.asOf}
            onChange={x => { const v = x.target.value; if (DATE.test(v)) setPw(p => { p.stop = v; }); }} /></Field>
          <Field label="Added to savings $/mo until then"><Num value={pw.saveMo} onChange={v => setPw(p => { p.saveMo = v ?? 0; })} /></Field>
          <Field label="Living costs $/mo after that, until January"><Num value={pw.spendMo} onChange={v => setPw(p => { p.spendMo = v ?? 0; })} /></Field>
          <Field label="Growth above inflation until then, % a year"><Num value={pw.growth} onChange={v => setPw(p => { p.growth = v ?? 0; })} /></Field>
        </>}
      </div>
      {!pw.on ? <div className="dm-caption">Off: withdrawals start in January {settings.firstCalendarYear} from the starting value under Portfolio. Turn this on if you'll keep adding to savings first.</div>
        : <div className="fi-pw-result">
          <div className="dm-kv dm-mono">
            <div>Starting value, {label(pw.asOf)} <b>{usd1(settings.initial)}</b></div>
            <div>+ savings, {e.workM} mo <b>{usd1(e.saved)}</b></div>
            {Math.abs(e.growth) >= 1 && e.pot > 0 && <div>+ growth <b>{usd1(e.growth)}</b></div>}
            <div>− living costs, {e.gapM} mo <b>{usd1(e.spent)}</b></div>
            <div>= first withdrawal in January {e.drawYear}, age {eff.startAge} <b>{usd1(e.pot)}</b></div>
          </div>
          <div className="fi-scroll short">
            <table className="dm-table fi-win">
              <thead><tr><th>Last day</th><th>First year</th><th>Age</th><th>Start value</th><th>Never broke</th><th>Broke</th><th>Median end</th></tr></thead>
              <tbody>
                {rows.map(x => (
                  <tr key={x.stop} className={x.stop === e.stop ? 'sel' : ''} tabIndex={0} onClick={() => setPw(p => { p.stop = x.stop; })}
                    onKeyDown={k => { if (k.key === 'Enter' || k.key === ' ') { k.preventDefault(); setPw(p => { p.stop = x.stop; }); } }}>
                    <td>{label(x.stop)}</td><td>{x.s.firstCalendarYear}</td><td>{x.s.startAge}</td><td>{usd1(x.s.initial)}</td>
                    <td>{x.st.neverBroke}/{x.st.count}</td><td>{x.st.broke}</td><td>{usd100(x.st.endReal.p50)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="dm-caption">Click a row to use that date for the whole page. All dollars are today's dollars. Income and withdrawal rows count their start years from the first withdrawal year, so check them after moving the date.</div>
        </div>}
    </div>
  );
}
