import { ReactNode, useEffect, useState } from 'react';
import { NEXT_YEAR, RUNWAY_DEFAULT, TODAY } from './defaults';
import { ACTIONS, ACTION_DEFAULTS, ENUMS, METRICS, OPS, clone, usd1 } from './fi';

/* eslint-disable @typescript-eslint/no-explicit-any */

// Number input: keeps the typed text, commits every parseable keystroke. scale=100 shows a fraction as percent.
export function Num({ value, onChange, scale = 1, step, width = 90, allowEmpty, label }: {
  value: number | null | undefined; onChange: (v: number | null) => void; scale?: number; step?: number; width?: number; allowEmpty?: boolean; label?: string;
}) {
  const show = (v: any) => (v == null || v === '' ? '' : String(+(v * scale).toPrecision(10)));
  const [text, setText] = useState(show(value));
  useEffect(() => {
    const cur = text.trim() === '' ? null : parseFloat(text) / scale;
    if (cur !== value && !(cur != null && value != null && Math.abs(cur - value) < 1e-12)) setText(show(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input className="fi-num" type="number" aria-label={label} step={step ?? 'any'} style={{ width }} value={text}
      onChange={e => {
        setText(e.target.value);
        if (e.target.value.trim() === '') { if (allowEmpty) onChange(null); return; }
        const v = parseFloat(e.target.value);
        if (isFinite(v)) onChange(v / scale);
      }} />
  );
}

export function Sel({ value, options, onChange, label }: { value: string; options: string[]; onChange: (v: string) => void; label?: string }) {
  return (
    <select className="fi-sel" aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      {options.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

export function Chk({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="fi-chk"><input type="checkbox" checked={!!value} onChange={e => onChange(e.target.checked)} />{label}</label>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="fi-field"><span>{label}</span>{children}</label>;
}

export function Group({ title, children, open = false }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="fi-group" open={open}>
      <summary>{title}</summary>
      <div className="fi-group-body">{children}</div>
    </details>
  );
}

const MIX = ['stocks', 'bonds', 'cash'];

export function Knobs({ s, set }: { s: any; set: (fn: (s: any) => void) => void }) {
  const st = s.strategy, al = s.allocation;
  const rw = s.runway || { on: false };
  const upd = (fn: (d: any) => void) => set(fn);
  return (
    <div className="fi-knobs">
      <Group title="Portfolio" open>
        <Field label="Starting value today $"><Num value={s.initial} onChange={v => upd(d => { d.initial = v ?? 0; })} width={110} /></Field>
        <Field label="Starting value as of"><input type="date" className="fi-sel" value={s.prework?.asOf ?? TODAY} onChange={e => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v)) upd(d => { d.prework = { ...(d.prework || {}), asOf: v }; }); }} /></Field>
        <Field label="Years"><Num value={s.years} step={1} onChange={v => upd(d => { d.years = Math.max(1, Math.round(v ?? 1)); })} /></Field>
        <Field label="Age in first year"><Num value={s.startAge} step={1} onChange={v => upd(d => { d.startAge = v ?? 0; })} /></Field>
        <Field label="First year of withdrawals"><Num value={s.firstCalendarYear ?? NEXT_YEAR} step={1} onChange={v => upd(d => { d.firstCalendarYear = v ?? NEXT_YEAR; })} /></Field>
        <Field label="Early years to track"><Num value={s.earlyYears ?? 15} step={1} onChange={v => upd(d => { d.earlyYears = Math.max(1, Math.round(v ?? 15)); })} /></Field>
        <Field label="Earliest market start year"><Num value={s.startYearMin} allowEmpty step={1} onChange={v => upd(d => { d.startYearMin = v; })} /></Field>
        <Field label="Latest market start year"><Num value={s.startYearMax} allowEmpty step={1} onChange={v => upd(d => { d.startYearMax = v; })} /></Field>
        <Chk label="Loop history" value={s.loop} onChange={v => upd(d => { d.loop = v; })} />
      </Group>
      <Group title="Strategy" open>
        <div className="fi-note">How much to spend each year before rules. <b>constant</b> = fixed % of start, adjusted for inflation. <b>sensible</b> = base % plus a slice of prior-year gains. <b>percent</b> = % of current balance. <b>oneOverN</b> = balance divided by years left. <b>annuity</b> = VPW-style payout. Min/Max clamp annual spend in today's dollars.</div>
        <Field label="Strategy"><Sel value={st.name} options={['sensible', 'constant', 'percent', 'oneOverN', 'annuity']} onChange={v => upd(d => { d.strategy.name = v; })} /></Field>
        {st.name === 'sensible' && <>
          <Field label="Base % of initial"><Num value={st.baseRate} onChange={v => upd(d => { d.strategy.baseRate = v ?? 0; })} /></Field>
          <Field label="Extras % of gains"><Num value={st.extrasRate} onChange={v => upd(d => { d.strategy.extrasRate = v ?? 0; })} /></Field>
        </>}
        {st.name === 'constant' && <Field label="Constant % of initial"><Num value={st.constantRate} onChange={v => upd(d => { d.strategy.constantRate = v ?? 0; })} /></Field>}
        {st.name === 'percent' && <Field label="% of portfolio"><Num value={st.percentRate} onChange={v => upd(d => { d.strategy.percentRate = v ?? 0; })} /></Field>}
        {st.name === 'annuity' && <Field label="Annuity rate % (VPW-style)"><Num value={st.annuityRate} onChange={v => upd(d => { d.strategy.annuityRate = v ?? 0; })} /></Field>}
        <div className="fi-inline">
          <Chk label="Min $" value={st.minOn} onChange={v => upd(d => { d.strategy.minOn = v; })} />
          <Num value={st.min} onChange={v => upd(d => { d.strategy.min = v ?? 0; })} />
        </div>
        <div className="fi-inline">
          <Chk label="Max $" value={st.maxOn} onChange={v => upd(d => { d.strategy.maxOn = v; })} />
          <Num value={st.max} onChange={v => upd(d => { d.strategy.max = v ?? 0; })} />
        </div>
      </Group>
      <Group title="Allocation and glide">
        <div className="fi-note"><b>Stocks</b> and <b>bonds</b> use actual US historical returns since 1871 (S&P composite with dividends, 10-year Treasuries) minus each sleeve's annual fee. <b>Cash</b> uses the fixed nominal <i>Cash growth %</i> below (not historical T-bills), so it never drops in nominal dollars but loses buying power when inflation is higher. <b>Glide</b> shifts from start % to end % over the plan.</div>
        {(['start', 'end'] as const).map(k => (
          <div key={k} className="fi-inline">
            <span className="fi-lbl">{k} %</span>
            {MIX.map((m, i) => <Num key={m} label={`${k} ${m} %`} width={58} value={al[k][i]} scale={100} onChange={v => upd(d => { d.allocation[k][i] = v ?? 0; })} />)}
          </div>
        ))}
        <div className="dm-caption">stocks / bonds / cash</div>
        <div className="fi-inline">
          <Chk label="Glide" value={al.glideOn} onChange={v => upd(d => { d.allocation.glideOn = v; })} />
          <Sel value={al.glide} options={['linear', 'fast']} onChange={v => upd(d => { d.allocation.glide = v; })} />
        </div>
        <div className="fi-inline">
          <Chk label="Rebalance every" value={al.rebalance} onChange={v => upd(d => { d.allocation.rebalance = v; })} />
          <Num value={al.rebalanceEvery} step={1} width={50} onChange={v => upd(d => { d.allocation.rebalanceEvery = Math.max(1, Math.round(v ?? 1)); })} /> yrs
        </div>
        <div className="fi-inline">
          <span className="fi-lbl">fees %</span>
          {MIX.map((m, i) => <Num key={m} label={`fee ${m} %`} width={58} step={0.01} value={al.fees[i]} scale={100} onChange={v => upd(d => { d.allocation.fees[i] = v ?? 0; })} />)}
        </div>
        <Field label="Cash growth %"><Num value={al.cashGrowth} onChange={v => upd(d => { d.allocation.cashGrowth = v ?? 0; })} /></Field>
      </Group>
      <Group title={`Income rows (${s.incomes.length})`}>
        <div className="fi-note">Scheduled income (Social Security, pension, rent) that reduces what your portfolio has to pay. Surplus income is reinvested. <b>start</b> is years from the first withdrawal year (0 = first year); <b>inflated</b> keeps the amount in today's dollars; <b>delay</b> waits to inflate until it starts.</div>
        <Rows rows={s.incomes} prefix="i" set={fn => upd(d => fn(d.incomes))} />
      </Group>
      <Group title={`Withdrawal rows (${s.withdrawals.length})`}>
        <div className="fi-note">Fixed costs paid on top of strategy spend (mortgage, college, one-time expense). Always paid in full, even in a runway floor year.</div>
        <Rows rows={s.withdrawals} prefix="w" set={fn => upd(d => fn(d.withdrawals))} />
      </Group>
      <Group title="Runway (cash buffer)">
        <div className="fi-note">A separate reserve carved out of your starting portfolio to pay spending in down-stock years so you don't sell stocks low. In up years, spending comes from invested assets and the buffer refills up to <b>Months × Hold</b> (real); any surplus sweeps back into stocks/bonds. If stocks are down and the buffer runs short, spending drops to <b>Floor $</b>. While the runway is on, it replaces the cash share under Allocation. It isn't automatically safer: money in the buffer misses stock growth, so compare Failure with it on and off.</div>
        <div className="fi-note"><b>Assumption:</b> the model knows whether stocks end the year up or down before it picks where to spend from. In real life you'd find out as you go, so treat the benefit as a best case.</div>
        <Chk label="Runway on" value={rw.on} onChange={v => upd(d => {
          d.runway = { ...RUNWAY_DEFAULT, ...(d.runway || {}), on: v };
        })} />
        {rw.on && <>
          <Field label="Cash $ at the start (0 = Months × Hold)"><Num value={rw.cash} width={110} onChange={v => upd(d => { d.runway.cash = v ?? 0; })} /></Field>
          <Field label="Months"><Num value={rw.months} onChange={v => upd(d => { d.runway.months = v ?? 0; })} /></Field>
          <Field label="Hold $/yr (sizes runway; spending follows strategy)"><Num value={rw.hold} onChange={v => upd(d => { d.runway.hold = v ?? 0; })} /></Field>
          <Field label="Floor $"><Num value={rw.floor} onChange={v => upd(d => { d.runway.floor = v ?? 0; })} /></Field>
          <Field label="Earns"><Sel value={rw.earn || 'cash'} options={['cash', 'bonds']} onChange={v => upd(d => { d.runway.earn = v; })} /></Field>
          <div className="fi-note"><b>Cash</b> earns the fixed nominal <i>Cash growth %</i> from Allocation minus the cash fee: steady in crashes, but eroded by high inflation. <b>Bonds</b> earns that historical year's US bond return minus the bond fee: higher long-run return, but can drop in rising-rate years right when stocks are down.</div>
          <Field label="Refill when"><Sel value={rw.refill || 'up'} options={['up', 'peak']} onChange={v => upd(d => { d.runway.refill = v; })} /></Field>
          <div className="fi-note"><b>up</b>: in any year stocks rise, spend from investments and refill. <b>peak</b>: keep spending from the buffer until stocks are back at their prior high, then refill. It avoids selling during a recovery but drains the buffer faster.</div>
        </>}
      </Group>
    </div>
  );
}

function Rows({ rows, prefix, set }: { rows: any[]; prefix: string; set: (fn: (rows: any[]) => void) => void }) {
  return (
    <div className="fi-rows">
      {rows.map((r, i) => (
        <div key={r.id} className={'fi-row' + (r.disabled ? ' off' : '')}>
          <input className="fi-txt" aria-label="label" value={r.label} onChange={e => set(a => { a[i].label = e.target.value; })} />
          <div className="fi-inline">
            <span className="fi-lbl">$</span><Num label="amount" value={r.amount} width={80} onChange={v => set(a => { a[i].amount = v ?? 0; })} />
            <span className="fi-lbl">start</span><Num label="start year index" value={r.start} step={1} width={46} onChange={v => set(a => { a[i].start = Math.round(v ?? 0); })} />
            {!r.forever && <><span className="fi-lbl">yrs</span><Num label="years" value={r.years} step={1} width={46} onChange={v => set(a => { a[i].years = Math.round(v ?? 0); })} /></>}
          </div>
          <div className="fi-inline">
            <Chk label="forever" value={r.forever} onChange={v => set(a => { a[i].forever = v; })} />
            <Chk label="inflated" value={r.inflated} onChange={v => set(a => { a[i].inflated = v; })} />
            {r.inflated && <Chk label="delay" value={r.delay} onChange={v => set(a => { a[i].delay = v; })} />}
            <Chk label="disabled" value={r.disabled} onChange={v => set(a => { a[i].disabled = v; })} />
            <button className="dm-button sm" onClick={() => set(a => { a.splice(i, 1); })}>Remove</button>
          </div>
        </div>
      ))}
      <button className="dm-button sm" onClick={() => set(a => {
        a.push({ id: `${prefix}-${Date.now().toString(36)}`, label: 'new row', amount: 0, start: 0, years: 1, forever: false, inflated: true, delay: false, disabled: false });
      })}>Add row</button>
    </div>
  );
}

export function RulesEditor({ rules, setRules, stats }: { rules: any[]; setRules: (fn: (r: any[]) => void) => void; stats: any[] }) {
  const [shut, setShut] = useState<Record<string, boolean>>(() => (typeof window !== 'undefined' && window.innerWidth < 900 ? Object.fromEntries(rules.map(r => [r.id, true])) : {}));
  const allShut = rules.length > 0 && rules.every(r => shut[r.id]);
  return (
    <div className="fi-rules">
      {rules.length > 0 && <button className="dm-button sm fi-collapse-all" onClick={() => setShut(Object.fromEntries(rules.map(r => [r.id, !allShut])))}>{allShut ? 'Expand all' : 'Collapse all'}</button>}
      {rules.length === 0 && <div className="dm-caption">No rules. Spending follows the strategy alone.</div>}
      {rules.map((r, i) => {
        const a = r.action || { type: 'add', amount: 0 };
        const st = stats[i];
        return (
          <div key={r.id + ':' + i} className={'fi-rule' + (r.enabled === false ? ' off' : '')}>
            <div className="fi-inline">
              <button className="dm-button sm" aria-expanded={!shut[r.id]} aria-label={shut[r.id] ? 'expand rule' : 'collapse rule'} onClick={() => setShut(x => ({ ...x, [r.id]: !x[r.id] }))}>{shut[r.id] ? '▸' : '▾'}</button>
              <Chk label="on" value={r.enabled !== false} onChange={v => setRules(x => { x[i].enabled = v; })} />
              <input className="fi-txt grow" aria-label="rule label" value={r.label} onChange={e => setRules(x => { x[i].label = e.target.value; })} />
              <button className="dm-button sm" aria-label="move up" disabled={i === 0} onClick={() => setRules(x => { const [m] = x.splice(i, 1); x.splice(i - 1, 0, m); })}>↑</button>
              <button className="dm-button sm" aria-label="move down" disabled={i === rules.length - 1} onClick={() => setRules(x => { const [m] = x.splice(i, 1); x.splice(i + 1, 0, m); })}>↓</button>
              <button className="dm-button sm" onClick={() => setRules(x => { const c = clone(x[i]); c.id = c.id + '-copy-' + Date.now().toString(36); c.label += ' (copy)'; x.splice(i + 1, 0, c); })}>Duplicate</button>
              <button className="dm-button sm" onClick={() => setRules(x => { x.splice(i, 1); })}>Delete</button>
            </div>
            {!shut[r.id] && <><div className="fi-cond">
              <span className="fi-lbl">when</span>
              {(r.when || []).map((c: any, j: number) => (
                <span key={j} className="fi-inline">
                  {j > 0 && <span className="fi-lbl">AND</span>}
                  <Sel label="metric" value={c.metric} options={METRICS} onChange={v => setRules(x => { x[i].when[j].metric = v; })} />
                  <Sel label="operator" value={c.op} options={OPS} onChange={v => setRules(x => { x[i].when[j].op = v; })} />
                  <Num label="value" value={c.value} width={80} onChange={v => setRules(x => { x[i].when[j].value = v ?? 0; })} />
                  <button className="dm-button sm" aria-label="remove condition" onClick={() => setRules(x => { x[i].when.splice(j, 1); })}>×</button>
                </span>
              ))}
              {(r.when || []).length === 0 && <span className="fi-lbl">always</span>}
              <button className="dm-button sm" onClick={() => setRules(x => { (x[i].when = x[i].when || []).push({ metric: 'portfolioPct', op: '<', value: 60 }); })}>+ condition</button>
            </div>
            <div className="fi-cond">
              <span className="fi-lbl">then</span>
              <Sel label="action" value={a.type} options={Object.keys(ACTIONS)} onChange={v => setRules(x => { x[i].action = { type: v, ...clone(ACTION_DEFAULTS[v]) }; })} />
              {ACTIONS[a.type]?.map(f => (
                <span key={f} className="fi-inline">
                  <span className="fi-lbl">{f}</span>
                  {ENUMS[f]
                    ? <Sel label={f} value={a[f] ?? ENUMS[f][0]} options={ENUMS[f]} onChange={v => setRules(x => { x[i].action[f] = v; })} />
                    : f === 'bucket'
                      ? <input className="fi-txt" style={{ width: 80 }} aria-label="bucket" value={a.bucket ?? ''} onChange={e => setRules(x => { x[i].action.bucket = e.target.value || undefined; })} />
                      : <Num label={f} value={a[f]} width={80} allowEmpty={f === 'cap'} onChange={v => setRules(x => { x[i].action[f] = v; })} />}
                </span>
              ))}
            </div></>}
            {st && <div className="fi-rule-stat dm-mono">
              fired in {st.windowsFired} windows · median years fired {Math.round(st.years.p50)} · median total {usd1(st.total.p50)}
            </div>}
          </div>
        );
      })}
      <button className="dm-button" onClick={() => setRules(x => {
        x.push({ id: 'rule-' + Date.now().toString(36), label: 'Cut $6k when portfolio under 60% of start', enabled: true, when: [{ metric: 'portfolioPct', op: '<', value: 60 }], action: { type: 'add', amount: -6000 } });
      })}>Add rule</button>
    </div>
  );
}
