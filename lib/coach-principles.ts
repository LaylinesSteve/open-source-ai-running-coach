/**
 * The coaching method for the plan prompts (generate and revise): short rules a reader can check a week
 * against. General training principles only. Ultras (50K+) also get ultraTrainingPromptBlock, so the rules
 * that block already has (fueling, terrain, taper detail) are left out here for them.
 */

function distanceNote(distance: string): string {
  const d = distance.toLowerCase();
  if (d.includes('half')) {
    return 'Half marathon: threshold or tempo work is the key session (20–40 min in total at RPE 6–7). Long runs get goal-pace segments in the last 6 weeks. Taper 10–14 days.';
  }
  if (d.includes('marathon')) {
    return 'Marathon: the long run and marathon-pace work are the key sessions. The long-run cap limits the long run, so peak weeks add a midweek medium-long run (about 60–70% of the long run). Goal-pace segments go inside long runs in the last 8 weeks. Practice race fueling on every long run. Taper 2–3 weeks.';
  }
  if (/\b(5|10)\s?k\b/.test(d)) {
    return '5K/10K: rotate short intervals at 5K effort (RPE 8–9), tempo at threshold effort (RPE 6–7) and strides after 1–2 easy runs a week. Long run 60–90 min, easy. Taper 7–10 days.';
  }
  return '';
}

export function coachPrinciplesBlock(opts: { distance: string; ultra: boolean }): string {
  const { distance, ultra } = opts;
  const lines = [
    '=== COACHING METHOD (check every week against these rules) ===',
    'Volume',
    "- Week 1 starts near the athlete's real recent volume: the \"Average of the last 4 full weeks\" line of the Strava data (code computes it; weeks with no run count as 0), not the volume the form hopes for. When that average is far below the older weeks, the athlete had a break: start low and rebuild. With no Strava runs, or with no such line, use the self-reported weekly mileage less about 10%.",
    '- A week is at most about 10% above the highest of the 3 weeks before it. Under about 20 mi a week, add at most about 1 mile per run day.',
    '- Every 3rd or 4th week is a cutback week: 20–30% less volume on the same run days.',
    '- The highest-volume week and the longest long run come 2–3 weeks before race day (3 for a marathon or longer). After that week the volume only goes down. Place the cutback weeks so that this holds.',
    "- The peak week is at most about twice week 1, or 10% above the athlete's highest Strava week of the last 6 months when that is higher.",
    'Intensity',
    '- About 80% of the weekly running is easy: full sentences, RPE 3–4.',
    '- At most 2 quality sessions a week (intervals, tempo, hills, goal pace); 1 for a beginner or a week under about 20 mi.',
    `- Never two hard days in a row. The long run is a hard day: no quality session the day before or after it${
      ultra ? ', except the ultra back-to-back long run' : ''
    }.`,
    'Sessions',
    '- Write every quality session in "notes" in full: warm-up, reps and length, recovery, cool-down, effort. Example: "2 mi easy, 5 × 4 min at RPE 7 with 2 min jog, 1 mi easy".',
    '- Effort is an RPE plus a pace range. Take the range from the Strava paces (typical easy pace, faster efforts). With no pace data, give RPE and talk-test words only. Never invent a pace.',
    ultra
      ? ''
      : '- A long run over about 90 minutes has a fueling target in its notes: 30–60 g of carbs and about 500–750 ml of fluid per hour, more in heat. For a trail race it also has a vert target.',
    'Purpose',
    '- Each week has one purpose. Put it in "phase" after the phase name, in a few words ("Build: hill strength"). Keep the phase names Base, Build, Peak, Taper and Race week.',
    '- Each coachTip says why that session exists.',
    "- Sessions become more race-specific in the last 6–8 weeks: the race's terrain, vert, goal pace and time of day.",
    ultra ? '' : '- Taper: keep the run days and a little intensity (strides, short goal-pace reps) while the volume drops.',
    'Strength and cross training',
    '- Schedule them by name in the plan; do not leave them out. On a day with no run, use a row with dist "0 mi". Add such a row only for a named strength or cross-training session; a plain rest day gets no row. No heavy leg work in the 48 hours before the long run or a quality session.',
    ultra ? '' : distanceNote(distance),
  ];
  return lines.filter(Boolean).join('\n');
}
