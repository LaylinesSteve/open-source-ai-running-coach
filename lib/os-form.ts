import 'server-only';

import { FORM_METRICS, FORM_WINDOW_DAYS, formSummary as formTables, paceBands, paceLabel, recentChange, weeklyTrend, weeksBetween, type FormMetric, type RunForm, type TrendPoint } from '@/lib/form-trends';
import { currentActor } from '@/lib/os-actor';
import type { OsFormSummary } from '@/lib/os-types';
import { getFormRecord, getFormStore } from '@/lib/store';
import { getUserFormRecord } from '@/lib/users';
import { metricsOf, videoChecksSummary, viewOf, type VideoCheck } from '@/lib/video-form';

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

/** The runs and the video checks of the account on the page. null when the account has no form data place yet. */
async function formData(): Promise<{ href: string; runs: RunForm[]; videoChecks: VideoCheck[] | undefined } | null> {
  const actor = currentActor();
  if (actor.kind === 'owner') {
    const store = await getFormStore();
    return { href: '/app/running-form', runs: store.runs, videoChecks: store.videoChecks };
  }
  const id = await getUserFormRecord(actor.userId);
  const record = id ? await getFormRecord(id) : null;
  return record ? { href: `/app/running-form/${record.id}`, runs: record.runs, videoChecks: record.videoChecks } : null;
}

/**
 * The form data as text for the coach of the Athlete OS: the same tables that the coach of the form page reads.
 * Empty when the account has no watch form data and no video check.
 */
export function formBrief(runs: RunForm[], videoChecks: VideoCheck[] | undefined, today: string): string {
  const from = daysBefore(today, FORM_WINDOW_DAYS - 1);
  const inRange = (Array.isArray(runs) ? runs : []).filter((r) => r && YMD.test(r.date) && r.runningMinutes > 0 && r.date >= from);
  const checks = (Array.isArray(videoChecks) ? videoChecks : []).filter((c) => c && YMD.test(c.date));
  const parts = [inRange.length ? formTables(inRange) : '', videoChecksSummary(checks)].filter(Boolean);
  if (!parts.length) return '';
  return [
    '=== RUNNING FORM (from the athlete\'s watch and phone video checks; the last 6 months) ===',
    'Units: cadence in steps per minute, ground contact time in ms, stride length in m, vertical oscillation in cm. ' +
      'Compare form at one pace, not across paces: faster running changes every number. ' +
      'These are trends for coaching cues, not a lab gait analysis and not a medical finding.',
    ...parts,
  ].join('\n\n');
}

/** The text of formBrief for the account on the page. */
export async function loadFormBrief(): Promise<string> {
  const data = await formData();
  return data ? formBrief(data.runs, data.videoChecks, new Date().toISOString().slice(0, 10)) : '';
}

/**
 * The form data of the account on the page. The owner has the form page of the site. A signed-in user has a private
 * form page of their own; before the first visit there is none, and 'href' is null.
 */
export async function loadFormSummary(): Promise<OsFormSummary> {
  // The form page uses the UTC day for its 6 months, so the tab uses the same day and shows the same numbers.
  const today = new Date().toISOString().slice(0, 10);
  const data = await formData();
  if (!data) return { href: null, runs: 0, metrics: [] };
  return formSummary(data.href, data.runs, data.videoChecks, today);
}
