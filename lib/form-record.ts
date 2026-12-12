/**
 * Rules for form records: what an upload may contain and how new runs join the stored ones.
 * Uploaded runs are analyzed in the athlete's browser, so the server checks every number here.
 */
import { FORM_METRICS, type Averages, type FormMetric, type RunForm } from '@/lib/form-trends';

/** Where a browser remembers its last form record (localStorage). */
export const FORM_RECORD_KEY = 'form-record';

/** About two years of daily runs; more than the charts can show. */
export const MAX_RUNS = 700;
/** Runs per upload request. A run is a few KB, so a batch stays far below request size limits. */
export const MAX_RUNS_PER_UPLOAD = 40;

const METRIC_RANGE: Record<FormMetric, [number, number]> = {
  cadence: [100, 260],
  gct: [50, 600],
  gctBalance: [20, 80],
  stride: [0.05, 3.5],
  vertOsc: [1, 25],
  vertRatio: [1, 25],
  power: [10, 1500],
  hr: [30, 240],
};
const MAX_BANDS = 40;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function num(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

function averages(raw: unknown): Averages {
  const out: Averages = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const { key } of FORM_METRICS) {
    const [min, max] = METRIC_RANGE[key];
    const value = num((raw as Record<string, unknown>)[key], min, max);
    if (value !== undefined) out[key] = Number(value.toFixed(2));
  }
  return out;
}

/** A clean copy of an uploaded run, or null when it isn't a plausible run. */
export function sanitizeRunForm(raw: unknown): RunForm | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = num(r.id, 1, 4_102_444_800); // up to the year 2100, in seconds
  const date = typeof r.date === 'string' && DATE_RE.test(r.date) ? r.date : undefined;
  const type = typeof r.type === 'string' && /^[a-z_]{1,40}$/.test(r.type) ? r.type : 'running';
  const miles = num(r.miles, 0, 300);
  const runningMinutes = num(r.runningMinutes, 0.1, 3000);
  if (id === undefined || !Number.isInteger(id) || !date || miles === undefined || runningMinutes === undefined) {
    return null;
  }

  const bands: RunForm['bands'] = {};
  if (r.bands && typeof r.bands === 'object') {
    for (const [band, value] of Object.entries(r.bands as Record<string, unknown>).slice(0, MAX_BANDS)) {
      if (!/^\d{1,2}$/.test(band) || !value || typeof value !== 'object') continue;
      const minutes = num((value as Record<string, unknown>).minutes, 0, 3000);
      if (minutes === undefined) continue;
      bands[band] = { minutes, metrics: averages((value as Record<string, unknown>).metrics) };
    }
  }

  const run: RunForm = { id, date, type, miles, runningMinutes, overall: averages(r.overall), bands };
  const fade = r.fade as Record<string, unknown> | undefined;
  if (fade && typeof fade === 'object') {
    run.fade = { first: averages(fade.first), last: averages(fade.last) };
  }
  return run;
}

/** Adds runs to the stored ones. A run with the same id replaces the stored one. Newest first. */
export function mergeRuns(stored: RunForm[], incoming: RunForm[]): RunForm[] {
  const byId = new Map(stored.map((run) => [run.id, run]));
  for (const run of incoming) byId.set(run.id, run);
  return [...byId.values()].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, MAX_RUNS);
}
