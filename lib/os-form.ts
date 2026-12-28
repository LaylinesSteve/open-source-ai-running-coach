import 'server-only';

import { FORM_METRICS, FORM_WINDOW_DAYS, paceBands, paceLabel, recentChange, weeklyTrend, weeksBetween, type FormMetric, type RunForm, type TrendPoint } from '@/lib/form-trends';
import { currentActor } from '@/lib/os-actor';
import type { OsFormSummary } from '@/lib/os-types';
import { getFormRecord, getFormStore } from '@/lib/store';
import { getUserFormRecord } from '@/lib/users';
import { metricsOf, viewOf, type VideoCheck } from '@/lib/video-form';

/** The numbers of the Running form tab: the same four that lead the form page. */
const TAB_METRICS: FormMetric[] = ['cadence', 'gct', 'stride', 'vertOsc'];
const DAY_MS = 24 * 60 * 60 * 1000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

function daysBefore(ymd: string, days: number): string {
  return new Date(Date.parse(`${ymd}T12:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
}

/** A change with its sign: "+3", "-0.4". A change that rounds to zero is "0", not "-0". */
function signed(value: number, decimals: number): string {
  const text = value.toFixed(decimals);
  if (Number(text) === 0) return '0';
  return value > 0 ? `+${text}` : text;
}

/**
 * The short view of form data for the tab. The rules are the rules of the form page: the last 6 months, compared at
 * the pace with the most running time, the last weeks against the first weeks.
 */
export function formSummary(href: string, runs: RunForm[], videoChecks: VideoCheck[] | undefined, today: string): OsFormSummary {
  const from = daysBefore(today, FORM_WINDOW_DAYS - 1);
  const withForm = (Array.isArray(runs) ? runs : []).filter((r) => r && YMD.test(r.date) && r.runningMinutes > 0);
  // No upper limit, as on the form page.
  const inRange = withForm.filter((r) => r.date >= from);
  const band = paceBands(inRange)[0]?.band;
  const trend = weeklyTrend(inRange, band ?? null);
  const ordered: TrendPoint[] = weeksBetween(from, today).flatMap((week) => trend.get(week) ?? []);

  const out: OsFormSummary = { href, runs: inRange.length, metrics: [] };
  const last = withForm.reduce((best, r) => (r.date > best ? r.date : best), '');
  if (last) out.lastRun = last;
  if (band !== undefined && Number.isFinite(band)) out.pace = paceLabel(band);
  for (const key of TAB_METRICS) {
    const meta = FORM_METRICS.find((m) => m.key === key);
    const sum = recentChange(ordered, key);
    if (!meta || !sum || !Number.isFinite(sum.recent)) continue;
    out.metrics.push({
      label: meta.label,
      unit: meta.unit,
      value: sum.recent.toFixed(meta.decimals),
      ...(sum.change !== undefined && Number.isFinite(sum.change) && sum.since ? { change: signed(sum.change, meta.decimals), since: sum.since } : {}),
    });
  }

  const check = (Array.isArray(videoChecks) ? videoChecks : []).find((c) => c && YMD.test(c.date));
  if (check) {
    const view = viewOf(check);
    const items = metricsOf(view).flatMap((m) => {
      const value = check[m.key];
      return typeof value === 'number' && Number.isFinite(value) ? [{ label: m.label, unit: m.unit, value: value.toFixed(m.decimals), typical: m.typical }] : [];
    });
    if (items.length) out.video = { date: check.date, view, items };
  }
  return out;
}

/**
 * The form data of the account on the page. The owner has the form page of the site. A signed-in user has a private
 * form page of their own; before the first visit there is none, and 'href' is null.
 */
export async function loadFormSummary(): Promise<OsFormSummary> {
  // The form page uses the UTC day for its 6 months, so the tab uses the same day and shows the same numbers.
  const today = new Date().toISOString().slice(0, 10);
  const actor = currentActor();
  if (actor.kind === 'owner') {
    const store = await getFormStore();
    return formSummary('/app/running-form', store.runs, store.videoChecks, today);
  }
  const id = await getUserFormRecord(actor.userId);
  const record = id ? await getFormRecord(id) : null;
  if (!record) return { href: null, runs: 0, metrics: [] };
  return formSummary(`/app/running-form/${record.id}`, record.runs, record.videoChecks, today);
}
