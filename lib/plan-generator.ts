/**
 * Generates training plan weeks from race date and distance.
 * 50K uses the classic 11-week trail progression; other distances use a default week count and progression.
 */

import { clampPlanWeeks, getDefaultWeeksForDistance } from '@/lib/race-distances';
import { progressBarData } from '@/lib/plan-progress';
import { endOfSundayWeek, startOfMondayWeekContaining } from '@/lib/training-week-calendar';

export interface PlanWeek {
  num: number;
  range: string;
  miles: string;
  phase: string;
  longRun: string;
  /** manual: the athlete set the miles of this day by hand. The coach and the code rules keep it. */
  runs: { day: string; dist: string; notes: string; long?: boolean; coachTip?: string; manual?: boolean }[];
  raceWeek?: boolean;
}

function formatDate(d: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[d.getMonth()]} ${d.getDate()}`;
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + days);
  return out;
}

/** Race week label for display (e.g. "50K", "Marathon", "5K"). */
function raceLabel(distance: string): string {
  return distance || 'Marathon';
}

/** Build long-run numbers (miles) for build + 2-week taper + race. Last entry is 0 (race). */
function buildLongRuns(numWeeks: number, distance: string): number[] {
  if (numWeeks === 11 && distance === '50K') {
    return [6, 8, 10, 11, 12, 14, 16, 18, 14, 8, 0];
  }
  const peakByDistance: Record<string, number> = {
    '5K': 3,
    '10K': 6,
    'Half Marathon': 12,
    'Marathon': 20,
    '50K': 18,
    '50 Mile': 28,
    '100K': 25,
    '100 Mile': 35,
  };
  const peak = peakByDistance[distance] ?? 18;
  const buildWeeks = Math.max(1, numWeeks - 3);
  const longRuns: number[] = [];
  for (let i = 0; i < buildWeeks; i++) {
    longRuns.push(Math.round((peak * (i + 1)) / buildWeeks));
  }
  longRuns.push(Math.round(peak * 0.75));
  longRuns.push(Math.min(8, Math.round(peak * 0.4)));
  longRuns.push(0);
  return longRuns;
}

export function generatePlanWeeks(
  raceDate: Date,
  distance: string = 'Marathon',
  explicitWeeks?: number
): PlanWeek[] {
  const numWeeks =
    explicitWeeks != null && Number.isFinite(explicitWeeks)
      ? clampPlanWeeks(Math.round(explicitWeeks))
      : getDefaultWeeksForDistance(distance);
  const raceSat = new Date(raceDate);
  raceSat.setHours(12, 0, 0, 0);
  const weekSaturdays: Date[] = [];
  for (let w = 0; w < numWeeks; w++) {
    weekSaturdays.push(addDays(raceSat, -7 * (numWeeks - 1 - w)));
  }

  const longRuns = buildLongRuns(numWeeks, distance);
  const raceWeekLabel = raceLabel(distance);

  const runDay = (d: Date) => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const m = d.getMonth() + 1;
    const day = d.getDate();
    return `${days[d.getDay()]} ${m}/${day}`;
  };

  const phases: string[] = [];
  for (let i = 0; i < numWeeks; i++) {
    if (i === numWeeks - 1) phases.push('Race week');
    else if (i === numWeeks - 2) phases.push('Taper 1');
    else if (i === numWeeks - 3) phases.push('Last full week');
    else if (i < 2) phases.push('Base');
    else if (i < numWeeks - 4) phases.push('Build');
    else phases.push('Peak');
  }

  const weeks: PlanWeek[] = [];
  for (let i = 0; i < numWeeks; i++) {
    const sat = weekSaturdays[i];
    const weekMonday = startOfMondayWeekContaining(sat);
    const weekSunday = endOfSundayWeek(weekMonday);
    const range = `${formatDate(weekMonday)}–${formatDate(weekSunday)}`;
    const isRaceWeek = i === numWeeks - 1;
    const longRun = isRaceWeek ? raceWeekLabel : `${longRuns[i]} mi`;
    const weeklyMi = isRaceWeek ? 0 : longRuns[i] * 2 + 4;
    const miles = isRaceWeek ? '—' : `~${weeklyMi} mi`;

    const tue = addDays(sat, -4);
    const thu = addDays(sat, -2);

    const runs = isRaceWeek
      ? [
          { day: runDay(addDays(sat, -4)), dist: '3–4 mi', notes: 'Keep legs moving', long: false, coachTip: '' },
          { day: runDay(addDays(sat, -2)), dist: '2–3 mi', notes: 'Optional', long: false, coachTip: '' },
          { day: runDay(addDays(sat, -1)), dist: 'Rest', notes: 'Or 20 min walk', long: false, coachTip: '' },
          { day: runDay(sat), dist: raceWeekLabel, notes: 'Race day', long: true, coachTip: '' },
        ]
      : [
          { day: runDay(tue), dist: longRuns[i] >= 10 ? '5 mi' : '4 mi', notes: '', long: false, coachTip: '' },
          { day: runDay(thu), dist: longRuns[i] >= 12 ? '5 mi' : '4 mi', notes: '', long: false, coachTip: '' },
          {
            day: runDay(sat),
            dist: longRun,
            notes: i === 0 ? 'Long run — easy' : i === numWeeks - 2 ? 'Long run — easy, last long before race' : 'Long run',
            long: true,
            coachTip: '',
          },
          { day: i < numWeeks - 2 ? '+ 1 optional' : 'Optional', dist: '2–3 mi', notes: '', long: false, coachTip: '' },
        ];

    weeks.push({
      num: i + 1,
      range,
      miles,
      phase: phases[i],
      longRun,
      runs,
      raceWeek: isRaceWeek,
    });
  }
  return weeks;
}

export function planWeeksToHtml(
  weeks: PlanWeek[],
  raceName: string,
  raceDate: string,
  raceUrl: string,
  distance: string = 'Marathon'
): string {
  const numWeeks = weeks.length;
  const raceDateFormatted = new Date(raceDate + 'T12:00:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const startDate = weeks[0]?.range?.split('–')[0] || '';
  const endDate = weeks[numWeeks - 1]?.range?.split('–')[1] || raceDateFormatted;
  const distanceLabel = distance || 'Marathon';

  const escapeHtml = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  // Every value from a person goes through escapeHtml: the page prints this HTML as it is.
  // The race link is written only when it is a real http(s) address.
  let safeUrl = '';
  try {
    const parsed = new URL(String(raceUrl || ''));
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') safeUrl = parsed.href;
  } catch {
    safeUrl = '';
  }

  const gridCols = Math.min(numWeeks, 52);

  const progressBars = progressBarData(weeks)
    .map(
      (d) =>
        `<div class="progress-bar-wrap" data-week="${d.weekNum}"><div class="progress-bar ${d.barClass}" style="height: ${d.pct}%;"></div><span class="progress-label">${escapeHtml(d.label)}</span><span class="progress-date">${escapeHtml(d.datePart)}</span></div>`
    )
    .join('\n      ');
  const weekCardsHtml = weeks
    .map((week) => {
      const cardClass = 'week-card' + (week.raceWeek ? ' race-week' : '');
      const runsHtml = week.runs
        .map((r) => {
          const tip = (r.coachTip || '').trim();
          const tipHtml = tip ? `<div class="run-coach-tip">${escapeHtml(tip)}</div>` : '';
          return `<div class="run-row ${r.long ? 'long' : ''}"><div class="run-row-top"><span class="run-day">${escapeHtml(r.day)}</span><span class="run-dist">${escapeHtml(r.dist)}</span><span class="run-notes">${escapeHtml(r.notes || '')}</span></div>${tipHtml}</div>`;
        })
        .join('');
      return `<div class="${cardClass}"><details><summary class="week-card-header"><div><div class="week-num">Week ${week.num}</div><div class="week-range">${escapeHtml(week.range)}</div></div><div class="week-meta"><span class="week-miles">${escapeHtml(week.miles)}</span><span class="week-phase">${escapeHtml(week.phase)}</span><span class="week-chevron">▼</span></div></summary><div class="week-body"><div class="week-body-inner"><div class="week-runs">${runsHtml}</div></div></div></details></div>`;
    })
    .join('\n    ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(raceName)} · ${escapeHtml(raceDateFormatted)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    :root { --bg: var(--c-bg, #0a0a0a); --surface: var(--c-card, #141414); --text: var(--c-text, #f5f5f5); --text-muted: var(--c-faint, #737373); --accent: var(--c-accent, #e85d04); --accent-bright: var(--c-accent-text, #ff6b1a); --border: var(--c-line, #262626); --success: var(--c-good-text, #22c55e); }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html { scroll-behavior: smooth; }
    body { font-family: 'Inter', sans-serif; background: var(--bg); color: var(--text); line-height: 1.5; overflow-x: hidden; }
    .font-display { font-family: 'Bebas Neue', sans-serif; letter-spacing: 0.02em; }
    .hero { min-height: 80vh; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; padding: 2rem; position: relative; background: radial-gradient(ellipse 80% 50% at 50% 120%, color-mix(in srgb, var(--accent) 15%, transparent) 0%, transparent 50%), var(--bg); }
    .hero h1 { font-size: clamp(3rem, 12vw, 8rem); line-height: 0.95; margin-bottom: 0.5rem; }
    .hero .sub { font-size: clamp(1rem, 2.5vw, 1.25rem); color: var(--text-muted); letter-spacing: 0.2em; text-transform: uppercase; margin-bottom: 1rem; }
    .hero .date { font-size: clamp(1.5rem, 5vw, 2.5rem); color: var(--accent); }
    .hero .weeks { margin-top: 2rem; padding: 0.5rem 1rem; border: 1px solid var(--border); font-size: 0.75rem; letter-spacing: 0.15em; text-transform: uppercase; color: var(--text-muted); }
    .hero a { color: var(--accent); font-size: 0.85rem; margin-top: 1rem; }
    section { max-width: 1100px; margin: 0 auto; padding: 4rem 1.5rem; }
    .section-label { font-size: 0.7rem; letter-spacing: 0.25em; text-transform: uppercase; color: var(--accent); margin-bottom: 0.5rem; }
    .section-title { font-size: clamp(2rem, 5vw, 3rem); margin-bottom: 2rem; }
    .progress-section { background: var(--surface); padding: 4rem 1.5rem; }
    .progress-grid { display: grid; grid-template-columns: repeat(${gridCols}, 1fr); gap: 0.5rem; align-items: stretch; height: 240px; margin-top: 1.5rem; }
    .progress-bar-wrap { height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; }
    .progress-bar { width: 100%; min-height: 8px; background: linear-gradient(180deg, var(--accent) 0%, var(--accent-bright) 100%); border-radius: 4px 4px 0 0; }
    .progress-bar.race { background: linear-gradient(180deg, var(--c-green, #22c55e) 0%, var(--c-good-text, #4ade80) 100%); }
    .progress-bar.taper { background: linear-gradient(180deg, var(--text-muted) 0%, var(--c-dim, #525252) 100%); }
    .progress-label { margin-top: 0.5rem; font-size: 0.7rem; font-weight: 600; }
    .progress-date { font-size: 0.6rem; color: var(--text-muted); }
    .week-card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; overflow: hidden; margin-bottom: 0.75rem; }
    .week-card details { display: block; }
    .week-card summary { list-style: none; cursor: pointer; }
    .week-card summary::-webkit-details-marker { display: none; }
    .week-card-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 1rem 1.25rem; }
    .week-num { font-size: 0.65rem; letter-spacing: 0.2em; color: var(--text-muted); }
    .week-range { font-size: 0.95rem; font-weight: 600; }
    .week-meta { display: flex; align-items: center; gap: 1rem; }
    .week-miles { font-family: 'Bebas Neue', sans-serif; font-size: 1.5rem; color: var(--accent); }
    .week-card.race-week .week-miles { color: var(--success); }
    .week-phase { font-size: 0.65rem; letter-spacing: 0.15em; text-transform: uppercase; color: var(--text-muted); padding: 0.2rem 0.4rem; border: 1px solid var(--border); border-radius: 4px; }
    .week-chevron { color: var(--text-muted); transition: transform 0.2s; }
    .week-card details[open] .week-chevron { transform: rotate(180deg); color: var(--accent); }
    .week-body { display: block; }
    .week-body-inner { padding: 0 1.25rem 1.25rem; border-top: 1px solid var(--border); }
    .run-row { padding: 0.5rem 0; border-bottom: 1px solid var(--border); font-size: 0.85rem; }
    .run-row:last-child { border-bottom: none; }
    .run-row-top { display: flex; align-items: flex-start; gap: 0.75rem; }
    .run-day { font-weight: 600; color: var(--text-muted); min-width: 85px; }
    .run-dist { font-weight: 600; color: var(--accent); }
    .run-row.long .run-dist { color: var(--accent-bright); }
    .run-notes { color: var(--text-muted); font-size: 0.8rem; }
    .run-coach-tip { margin-top: 0.35rem; padding-left: 0.5rem; border-left: 3px solid var(--accent); color: var(--text-muted); font-size: 0.8rem; font-style: italic; line-height: 1.4; }
    .cta-section { text-align: center; padding: 4rem 1.5rem; background: var(--surface); }
    .cta-section .date-big { font-size: clamp(2.5rem, 8vw, 4rem); color: var(--accent); margin: 1rem 0; }
    @media (max-width: 768px) { .progress-grid { grid-template-columns: repeat(6, 1fr); height: 280px; } }
  </style>
</head>
<body>
  <header class="hero">
    <h1 class="font-display">${escapeHtml(distanceLabel)}</h1>
    <p class="sub">Trail</p>
    <p class="date font-display">${raceDateFormatted}</p>
    <p class="weeks">${numWeeks} Week${numWeeks === 1 ? '' : 's'} · ${escapeHtml(startDate)} → ${escapeHtml(endDate)}</p>
    ${safeUrl ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener">Race info</a>` : ''}
  </header>
  <section class="progress-section" id="progress">
    <p class="section-label">Weekly mileage</p>
    <h2 class="section-title font-display">Build to race day</h2>
    <div class="progress-grid">
      ${progressBars}
    </div>
  </section>
  <section id="weeks">
    <p class="section-label">Weekly plan</p>
    <h2 class="section-title font-display">${numWeeks} week${numWeeks === 1 ? '' : 's'}</h2>
    <div class="weeks-grid" id="weeksGrid">
    ${weekCardsHtml}
    </div>
  </section>
  <section class="cta-section">
    <p class="section-label">Race day</p>
    <h2 class="section-title font-display">${escapeHtml(raceName)}</h2>
    <p class="date-big font-display">${raceDateFormatted}</p>
    <p style="color: var(--text-muted);">Save this page. You’ve got this.</p>
  </section>
</body>
</html>`;
}
