// Run: node tests/engine.test.mjs   (Node 22.18 or newer, no install)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../src/engine/engine-v2.js';
import { EXAMPLE, PREWORK_DEFAULT, SELF_CHECK, applyPrework, monthEnds, normalize, preworkEffect } from '../src/defaults.ts';

const E = globalThis.FIEngine;
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const tape = E.parseTape(read('../src/engine/tape.csv'));
assert.ok(tape.length > 100 && tape.every((r, i) => Object.values(r).every(Number.isFinite) && (i === 0 || r.year === tape[i - 1].year + 1)), 'tape has no gaps');

// Every year starts at the price level where the last one ended, and long-run averages are plausible.
assert.ok(tape.every((r, i) => i === 0 || r.cpiStart === tape[i - 1].cpiEnd), 'CPI chains from year to year');
const cagr = k => tape.reduce((a, r) => a * (1 + r[k]), 1) ** (1 / tape.length) - 1;
assert.ok(cagr('stocks') > 0.08 && cagr('stocks') < 0.11 && cagr('bonds') > 0.03 && cagr('bonds') < 0.06, 'long-run returns');

// 1. The engine against a separate, minimal simulator: fixed real withdrawal, yearly rebalance, no fees.
const S = SELF_CHECK.settings, [ws, wb] = S.allocation.start;
const run = E.simulate(tape, S, []);
for (const w of run.windows) {
  const rows = tape.filter(r => r.year >= w.start && r.year < w.start + S.years);
  let pot = S.initial, broke = false;
  for (const r of rows) {
    const draw = S.initial * (S.strategy.constantRate / 100) * (r.cpiStart / rows[0].cpiStart);
    if (draw >= pot) { broke = true; pot = 0; break; }
    pot -= draw;
    pot = pot * ws * (1 + r.stocks) + pot * wb * (1 + r.bonds);
  }
  assert.equal(w.broke, broke, `${w.start} broke`);
  const real = pot / (rows.at(-1).cpiEnd / rows[0].cpiStart);
  assert.ok(Math.abs(w.real.at(-1) - real) < 1, `${w.start}: engine ${w.real.at(-1)} vs ${real}`);
}

// 2. The value the page footer checks itself against.
const check = `${run.stats.count}/${run.stats.broke}/${Math.round(run.stats.endReal.p50)}`;
const expected = read('../src/App.tsx').match(/CHECK_EXPECTED = '([^']*)'/)[1];
if (process.argv.includes('--print')) console.log(check);
else assert.equal(check, expected, 'CHECK_EXPECTED in App.tsx');

// 3. Income offsets the draw: a rule that pays the whole withdrawal leaves the pot untouched by spending.
const paid = E.simulate(tape, S, [{ id: 'j', label: 'work', enabled: true, when: [], action: { type: 'income', amount: 40000 } }]);
assert.equal(paid.stats.broke, 0);

// 4. The example and a nearly empty import both run.
for (const x of [EXAMPLE, normalize({ settings: { initial: 500000 } }), normalize({})]) {
  const r = E.simulate(tape, x.settings, x.rules);
  assert.ok(r.stats.count > 50 && Number.isFinite(r.stats.endReal.p50));
}
// 5. Before you retire: months, savings, living costs, first year and age.
assert.equal(monthEnds('2027-01-15', '2027-12-31'), 12);
assert.equal(monthEnds('2027-01-31', '2027-02-28'), 1);
assert.equal(monthEnds('2027-06-10', '2027-06-10'), 0);
const pw = { ...PREWORK_DEFAULT, on: true, asOf: '2027-01-01', stop: '2028-06-30', saveMo: 1000, spendMo: 3000, growth: 0 };
const e = preworkEffect(100000, pw, pw.stop);
assert.deepEqual([e.workM, e.gapM, e.pot, e.drawYear], [18, 6, 100000 + 18000 - 18000, 2029]);
const g = preworkEffect(100000, { ...pw, saveMo: 0, spendMo: 0, growth: 5, stop: '2028-12-31' }, '2028-12-31');
assert.ok(Math.abs(g.pot - 100000 * 1.05 ** 2) < 0.01, 'two years of 5% growth');
assert.equal(preworkEffect(1000, pw, '2027-01-01').pot, 0, 'never below zero');
assert.equal(preworkEffect(1000, pw, '2020-01-01').stop, '2027-01-01', 'a stop date in the past means today');
const a = applyPrework({ initial: 100000, startAge: 50, firstCalendarYear: 2028, prework: pw });
assert.deepEqual([a.firstCalendarYear, a.startAge], [2029, 51]);
assert.equal(applyPrework({ initial: 5, prework: { ...pw, on: false } }).initial, 5);

// 6. Inputs people will type by accident: report what happens.
for (const [name, patch] of Object.entries({ 'empty pot': { initial: 0 }, '1 year': { years: 1 }, '200 years': { years: 200 }, '200 years, loop': { years: 200, loop: true }, 'start after the data': { startYearMin: 2100 }, 'mix not 100%': { allocation: { start: [0.9, 0.9, 0], end: [0.9, 0.9, 0] } } })) {
  let out; try { const r = E.simulate(tape, normalize({ settings: { ...EXAMPLE.settings, ...patch } }).settings, EXAMPLE.rules).stats; out = `${r.broke}/${r.count} broke, median end ${Math.round(r.endReal.p50)}`; } catch (x) { out = 'error: ' + x.message; }
  console.log(`  ${name}: ${out}`);
}
// 7. Damaged files are repaired, good ones pass through unchanged.
const bad = normalize({ settings: { years: 'x', initial: null, startYearMin: 'a', incomes: [{}, null, 4], allocation: { start: 'x', fees: [1] }, strategy: 7, prework: [] }, rules: [{}, null, { id: 'a', when: 'no', action: { type: 'add', amount: 1 } }] });
assert.equal(bad.settings.years, 40); assert.equal(bad.settings.initial, 1000000); assert.equal(bad.settings.incomes.length, 1);
assert.deepEqual(bad.settings.allocation.start, [0.75, 0.2, 0.05]); assert.equal(bad.rules.length, 2);
assert.ok(E.simulate(tape, bad.settings, bad.rules).stats.count > 50);
const same = normalize(EXAMPLE); delete same.settings.startYearMin; delete same.settings.startYearMax;
assert.deepEqual(same, JSON.parse(JSON.stringify(EXAMPLE)));
const ex = E.simulate(tape, EXAMPLE.settings, EXAMPLE.rules).stats;
console.log(`ok: ${run.windows.length} windows match the independent simulator; example ${ex.broke}/${ex.count} broke`);
