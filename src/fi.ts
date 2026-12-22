import './engine/engine-v2.js';
import tapeCsv from './engine/tape.csv';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const FIEngine: any = (globalThis as any).FIEngine;
export const embeddedCsv: string = tapeCsv;

export type Distro = { min: number; p10: number; p25: number; p50: number; p75: number; p90: number; max: number; mean: number };

export const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export const usd100 = (v: number | null | undefined) =>
  v == null || !isFinite(v) ? '–' : '$' + (Math.round(v / 100) * 100).toLocaleString('en-US');
export const usd1 = (v: number | null | undefined) =>
  v == null || !isFinite(v) ? '–' : '$' + Math.round(v).toLocaleString('en-US');
export const pct = (v: number) => (Math.round(v * 10) / 10).toFixed(1) + '%';

export const METRICS = [
  'portfolioReal', 'portfolioPct', 'lastReturnPct', 'runwayMonths', 'yearIndex', 'age', 'strategyReal', 'strategyRawReal',
];
export const OPS = ['>', '>=', '<', '<=', '=='];
export const ACTIONS: Record<string, string[]> = {
  add: ['amount'],
  addPct: ['pct'],
  set: ['amount'],
  floor: ['amount'],
  cap: ['amount'],
  extra: ['amount', 'from', 'bucket'],
  income: ['amount'],
  redirect: ['metric', 'threshold', 'cap', 'bucket', 'fund', 'remainder', 'from'],
};
export const ACTION_DEFAULTS: Record<string, any> = {
  add: { amount: -6000 },
  addPct: { pct: -10 },
  set: { amount: 36000 },
  floor: { amount: 24000 },
  cap: { amount: 48000 },
  extra: { amount: 5000, from: 'invested', bucket: '' },
  income: { amount: 6000 },
  redirect: { metric: 'strategyRawReal', threshold: 60000, cap: 20000, bucket: 'gifts', fund: 'extra', remainder: 'spend', from: 'invested' },
};
export const ENUMS: Record<string, string[]> = {
  from: ['invested', 'runway'],
  fund: ['extra', 'carve'],
  remainder: ['spend', 'drop'],
  metric: METRICS,
};
