/**
 * Pure parsers and helpers for StreamFit gym classes. No server imports, so a client component can use this file.
 * Each parser takes `unknown`, checks each field, and never throws: the StreamFit API has no contract.
 */
import {
  type GymSectionKind,
  DEFAULT_GYM_LEVEL,
  GYM_LEVELS,
  GYM_CONNECT_PATH,
  GYM_INTENT_DAYS,
  GYM_LIMITS,
  GYM_SYNC,
  OS_DATE_RE,
  STREAMFIT_WEB_HOSTS,
  type GymClass,
  type GymIntent,
  type GymIntents,
  type GymLevel,
  type GymPlan,
  type GymScoreType,
  type GymSection,
  type GymTokenRequest,
  type LegLoad,
  type StreamfitTokens,
  type TrainingEntry,
} from '@/lib/os-types';

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

// ---- Text ----

// The six XML names, the spaces, and the typography that rich-text editors write in workout text.
const NAMED_ENTITIES = new Map<string, string>([
  ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"],
  ['nbsp', ' '], ['ensp', ' '], ['emsp', ' '], ['thinsp', ' '],
  ['ndash', '–'], ['mdash', '—'], ['minus', '−'], ['hellip', '…'],
  ['lsquo', '‘'], ['rsquo', '’'], ['ldquo', '“'], ['rdquo', '”'], ['prime', '′'], ['Prime', '″'],
  ['times', '×'], ['divide', '÷'], ['plusmn', '±'], ['deg', '°'],
  ['frac12', '½'], ['frac14', '¼'], ['frac34', '¾'],
  ['le', '≤'], ['ge', '≥'], ['ne', '≠'], ['rarr', '→'], ['larr', '←'],
  ['middot', '·'], ['bull', '•'], ['copy', '©'], ['reg', '®'], ['trade', '™'],
  ['eacute', 'é'], ['egrave', 'è'], ['agrave', 'à'], ['ccedil', 'ç'], ['ntilde', 'ñ'],
  ['auml', 'ä'], ['ouml', 'ö'], ['uuml', 'ü'],
]);

/** One pass, so "&amp;lt;" becomes "&lt;" and not "<". A name that is not in the map stays as it is. */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,30});/gi, (match, body: string) => {
    if (body[0] !== '#') return NAMED_ENTITIES.get(body) ?? NAMED_ENTITIES.get(body.toLowerCase()) ?? match;
    const code = /^#x/i.test(body) ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    if (code === 9 || code === 10 || code === 13 || code === 160) return ' ';
    if (!Number.isFinite(code) || code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
    return String.fromCodePoint(code);
  });
}

const TAG_RE = /<\/?[a-z!][^>]*>/gi;

// Tags that start a new line. A run of them (for example "</div><div>") is one line break.
const BLOCK_TAG = '<\\/?(?:p|div|ul|ol|li|h[1-6]|table|thead|tbody|tr|blockquote|pre)\\b[^>]*>';
const BLOCK_RUN_RE = new RegExp(`${BLOCK_TAG}(?:\\s*${BLOCK_TAG})*\\s*`, 'gi');

function blockBreak(run: string): string {
  const items = run.match(/<\/?li\b/gi);
  return items && !items[items.length - 1].startsWith('</') ? '\n- ' : '\n';
}

/**
 * For the text after the entity decode. It matches only text with the form of a real tag: a known name,
 * alone or with an attribute, on one line. So "<RX weight ... >10:00" is text and stays.
 */
const DECODED_TAG_RE =
  /<\/?(?:a|b|i|u|p|br|hr|div|span|strong|em|ul|ol|li|h[1-6]|img|font|table|thead|tbody|tr|td|th|script|style|iframe|svg|object|embed|form|input|button|link|meta)(?:\s*\/?|\s+[a-z][\w:-]*\s*=[^<>\n]*)>/gi;

/** Plain text from the HTML of a section. Tags, images and link targets do not stay. */
export function htmlToText(html: unknown, max: number = GYM_LIMITS.text): string {
  if (typeof html !== 'string') return '';
  const stripped = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/<\/t[dh]\s*>\s*/gi, ' ')
    // Before <br>, so the line break of an empty block ("<div><br></div>") is not part of a run.
    .replace(BLOCK_RUN_RE, blockBreak)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(TAG_RE, '');
  // An encoded tag ("&lt;b&gt;") becomes a tag again after the decode, so real tags are removed one more time.
  return decodeEntities(stripped)
    .replace(DECODED_TAG_RE, '')
    .replace(/[\r\t\f\v\u00a0]/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, Math.max(0, max))
    .trimEnd();
}

// ---- Sections ----

function scoreItems(scores: unknown): Obj[] {
  return Array.isArray(scores) ? scores.filter(isObj) : [];
}

/** A title that names the skill or strength part of a class: "SKILL", "STRENGTH", "WEIGHTLIFTING", "GYMNASTICS", "ACCESSORY". */
const SKILL_TITLE = /SKILL|STRENGTH|WEIGHT ?LIFT|\bLIFT|GYMNASTIC|ACCESSOR|BARBELL/i;

/** Whether a section title names the skill or strength part. A section stored as "info" can still be this part. */
export function isSkillTitle(title: string): boolean {
  return SKILL_TITLE.test(String(title ?? ''));
}

export function classifySection(
  title: string,
  scores: unknown,
  timer: unknown
): Pick<GymSection, 'kind' | 'level' | 'scoreTypes' | 'movement'> {
  const t = String(title ?? '').trim().toUpperCase();
  const items = scoreItems(scores);

  const scoreTypes: GymScoreType[] = [];
  const add = (type: GymScoreType) => {
    if (!scoreTypes.includes(type)) scoreTypes.push(type);
  };
  let movement: string | undefined;
  for (const item of items) {
    for (const [key, value] of Object.entries(item)) {
      if (!value) continue;
      if (key === 'time') add('time');
      else if (key === 'round_reps') add('rounds_reps');
      else if (key === 'weight') add('weight');
      else if (key !== 'personal_record') add('other');
    }
    const pr = item.personal_record;
    if (!movement && isObj(pr) && typeof pr.movement_name === 'string') {
      movement = htmlToText(pr.movement_name, GYM_LIMITS.movement) || undefined;
    }
  }

  const hasPr = items.some((item) => !!item.personal_record);
  // The gym puts a timer of type "none" on a notice (a birthday, the list of the week). That is not a timer.
  const hasTimer = isObj(timer) && typeof timer.type === 'string' && timer.type !== '' && timer.type !== 'none';

  // The three scaling levels of the metcon. FITNESS + comes before FITNESS.
  if (/^PERFORMANCE/.test(t)) return { kind: 'metcon', level: 'performance', scoreTypes };
  if (/^FITNESS\s*\+/.test(t)) return { kind: 'metcon', level: 'fitness_plus', scoreTypes };
  if (/^FITNESS\b/.test(t)) return { kind: 'metcon', level: 'fitness', scoreTypes };
  if (/WARM/.test(t)) return { kind: 'warmup', scoreTypes };
  if (/COOL/.test(t)) return { kind: 'cooldown', scoreTypes };
  if (/STIMULUS/.test(t)) return { kind: 'info', scoreTypes };
  if (scoreTypes.includes('weight') || hasPr || /\d+\s*[X×]\s*\d+/.test(t) || isSkillTitle(t)) {
    return movement ? { kind: 'strength', scoreTypes, movement } : { kind: 'strength', scoreTypes };
  }
  if (scoreTypes.includes('time') || scoreTypes.includes('rounds_reps') || hasTimer) {
    return { kind: 'metcon', scoreTypes };
  }
  if (scoreTypes.length === 0 && !hasPr && !hasTimer) return { kind: 'info', scoreTypes };
  return { kind: 'other', scoreTypes };
}

function mmss(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function shortPrimitive(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value.trim()) return htmlToText(value, GYM_LIMITS.score);
  return undefined;
}

/** The owner's score as short text. The shape of user_scores is not known, so this is a best effort. */
export function parseUserScore(userScores: unknown): string | undefined {
  try {
    if (!Array.isArray(userScores)) return undefined;
    const item = userScores.find(isObj);
    if (!item) return undefined;

    let text: string | undefined;
    const time = [item.time, item.time_in_seconds, item.seconds].find(
      (v) => finite(v) !== undefined || (typeof v === 'string' && v.trim() !== '')
    );
    const rounds = finite(item.rounds);
    const reps = finite(item.reps);
    const weight = shortPrimitive(item.weight);
    if (typeof time === 'number') text = mmss(time);
    else if (typeof time === 'string') text = shortPrimitive(time);
    else if (rounds !== undefined && reps !== undefined) text = `${rounds} rounds + ${reps} reps`;
    else if (weight) text = typeof item.unit === 'string' && item.unit.trim() ? `${weight} ${item.unit.trim()}` : weight;
    else text = [item.value, item.score, item.result].map(shortPrimitive).find(Boolean);

    if (!text) return undefined;
    if (item.rx === true) text += ' Rx';
    return text.slice(0, GYM_LIMITS.score).trim() || undefined;
  } catch {
    return undefined;
  }
}

/**
 * The owner's best lifts for a section's movement. Shape seen on real data:
 * user_prs: [{ score_type: 'rep_max', best_pr: { scores: { rep_max1: '277.50', rep_max2: '235.00', rep_max_type: 'pounds', time } } }]
 */
export function parseUserPr(userPrs: unknown): string | undefined {
  try {
    if (!Array.isArray(userPrs)) return undefined;
    const item = userPrs.find((p) => isObj(p) && isObj(p.best_pr) && isObj(p.best_pr.scores));
    if (!item) return undefined;
    const scores = (item.best_pr as Record<string, unknown>).scores as Record<string, unknown>;
    const unitRaw = typeof scores.rep_max_type === 'string' ? scores.rep_max_type.toLowerCase() : '';
    const unit = unitRaw.startsWith('pound') || unitRaw === 'lb' ? 'lb' : unitRaw.startsWith('kilo') || unitRaw === 'kg' ? 'kg' : '';
    const parts: string[] = [];
    for (const key of Object.keys(scores).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
      const m = /^rep_max(\d{1,2})$/.exec(key);
      const value = Number(scores[key]);
      if (!m || !Number.isFinite(value) || value <= 0) continue;
      parts.push(`${m[1]}RM ${Math.round(value * 100) / 100}${unit ? ' ' + unit : ''}`);
      if (parts.length >= 5) break;
    }
    if (!parts.length) {
      const time = shortPrimitive(scores.time);
      if (time) parts.push(time);
    }
    return parts.join(', ').slice(0, GYM_LIMITS.score).trim() || undefined;
  } catch {
    return undefined;
  }
}

const CLOCK_RE = /^\d{1,2}:\d{2}(:\d{2})?$/;

function parseTimer(raw: unknown): GymSection['timer'] {
  if (!isObj(raw) || typeof raw.type !== 'string' || !raw.type.trim()) return undefined;
  const timer: NonNullable<GymSection['timer']> = { type: htmlToText(raw.type, 20) };
  if (!timer.type) return undefined;
  const rounds = finite(raw.rounds);
  if (rounds !== undefined) timer.rounds = rounds;
  if (typeof raw.work === 'string' && CLOCK_RE.test(raw.work)) timer.work = raw.work;
  if (typeof raw.rest === 'string' && CLOCK_RE.test(raw.rest)) timer.rest = raw.rest;
  return timer;
}

/**
 * Sections of a workout, built field by field. Sections for coaches only are skipped.
 * This function does not read coach_notes, all_scores, or coaches.
 */
function parseSections(raw: unknown): GymSection[] {
  if (!Array.isArray(raw)) return [];
  const sections: GymSection[] = [];
  for (const item of raw) {
    if (sections.length >= GYM_LIMITS.sections) break;
    try {
      if (!isObj(item) || item.is_coach_only) continue;
      const id = finite(item.id);
      if (id === undefined) continue;
      const title = htmlToText(item.title, GYM_LIMITS.title);
      const text = htmlToText(item.description, GYM_LIMITS.text);
      if (!title && !text) continue;
      const section: GymSection = { id, title, text, ...classifySection(title, item.scores, item.timer_data) };
      const timer = parseTimer(item.timer_data);
      if (timer) section.timer = timer;
      const myScore = parseUserScore(item.user_scores);
      if (myScore) section.myScore = myScore;
      const myPr = parseUserPr(item.user_prs);
      if (myPr) section.myPr = myPr;
      sections.push(section);
    } catch {
      // A bad section does not stop the other sections.
    }
  }
  return sections;
}

// ---- Classes ----

function zoneParts(isoUtc: string, timeZone: string, options: Intl.DateTimeFormatOptions): Record<string, string> | null {
  try {
    const ms = Date.parse(isoUtc);
    if (!Number.isFinite(ms)) return null;
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, ...options }).formatToParts(new Date(ms));
    return Object.fromEntries(parts.map((part) => [part.type, part.value]));
  } catch {
    return null;
  }
}

/** Wall time 'HH:MM' of a UTC instant in a zone. '' on a bad input. */
export function localHm(isoUtc: string, timeZone: string): string {
  const parts = zoneParts(isoUtc, timeZone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return parts?.hour && parts.minute ? `${parts.hour.padStart(2, '0')}:${parts.minute.padStart(2, '0')}` : '';
}

function localDate(isoUtc: string, timeZone: string): string {
  const parts = zoneParts(isoUtc, timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const date = parts ? `${parts.year}-${parts.month}-${parts.day}` : '';
  return OS_DATE_RE.test(date) ? date : isoUtc.slice(0, 10);
}

/**
 * The owner's place in a class, from the booleans that StreamFit gives for the signed-in user.
 * Seen on real data: registered true / false, checked_in true / null. Only real booleans count.
 * A check-in is a place. A waitlist place is not. undefined when the row does not say.
 */
export function parseRegistered(raw: unknown): boolean | undefined {
  if (!isObj(raw)) return undefined;
  if (raw.checked_in === true) return true;
  if (raw.is_in_waitlist === true) return false;
  return typeof raw.registered === 'boolean' ? raw.registered : undefined;
}

/** One row of the attended list or of the schedule. null for a row that is canceled or not usable. */
export function parseListWorkout(raw: unknown, attended: boolean): GymClass | null {
  try {
    if (!isObj(raw) || raw.canceled === true) return null;
    const id = finite(raw.id);
    const startMs = typeof raw.scheduled_at === 'string' ? Date.parse(raw.scheduled_at) : NaN;
    if (id === undefined || !Number.isFinite(startMs)) return null;
    const startAt = new Date(startMs).toISOString();

    // A zone that Intl does not know gives no wall time, so UTC is used.
    const zone = typeof raw.timezone === 'string' ? raw.timezone.trim() : '';
    const timeZone = zone && localHm(startAt, zone) ? zone : 'UTC';

    const endMs = typeof raw.end_at === 'string' ? Date.parse(raw.end_at) : NaN;
    const endOk = Number.isFinite(endMs) && endMs > startMs;
    const fromEnd = endOk ? Math.round((endMs - startMs) / 60000) : 0;
    const given = finite(raw.duration_minutes);
    const durationMin =
      given !== undefined && given >= 1 && given <= 600
        ? Math.round(given)
        : fromEnd >= 1 && fromEnd <= 600
          ? fromEnd
          : 60;

    const result: GymClass = {
      id,
      name: htmlToText(raw.name, GYM_LIMITS.name) || 'Class',
      date:
        typeof raw.timezone_date === 'string' && OS_DATE_RE.test(raw.timezone_date)
          ? raw.timezone_date
          : localDate(startAt, timeZone),
      startAt,
      endAt: new Date(endOk ? endMs : startMs + durationMin * 60000).toISOString(),
      timeZone,
      startLocal: localHm(startAt, timeZone),
      durationMin,
      attended,
      sections: [],
      detail: 'none',
      detailTries: 0,
    };
    const classType = htmlToText(raw.class_type_name, GYM_LIMITS.name);
    if (classType) result.classType = classType;
    if (typeof raw.in_person === 'boolean') result.inPerson = raw.in_person;
    const registered = parseRegistered(raw);
    if (registered !== undefined) result.registered = registered;

    // Schedule rows can include the programmed sections.
    const sections = parseSections(raw.sections);
    if (sections.length > 0) {
      result.sections = sections;
      result.detail = 'full';
    }
    return result;
  } catch {
    return null;
  }
}

/** Apply the `data` object of GET /workouts/{id} to a stored class. One call is one detail try. */
export function parseDetailWorkout(raw: unknown, base: GymClass, nowIso: string): GymClass {
  const tried: GymClass = { ...base, detailTries: (base.detailTries || 0) + 1, detailAt: nowIso };
  try {
    if (!isObj(raw)) return tried;
    // The detail is newer than the list row, so its answer on the owner's place wins.
    const registered = parseRegistered(raw);
    if (registered !== undefined) tried.registered = registered;
    const sections = parseSections(raw.sections);
    if (sections.length > 0) return { ...tried, sections, detail: 'full' };
    const future = Date.parse(base.startAt) > Date.parse(nowIso);
    return { ...tried, sections: [], detail: raw.hide_sections || future ? 'hidden' : 'empty' };
  } catch {
    return tried;
  }
}

export function needsDetail(c: GymClass): boolean {
  if (c.detail === 'none') return true;
  return (c.detail === 'hidden' || c.detail === 'empty') && c.detailTries < GYM_SYNC.detailTries;
}

/**
 * Merge by id. The incoming row gives the class fields. The stored row keeps its detail when it is 'full'
 * and the incoming row is not, and also when the incoming row is a list row ('none'):
 * a list row has no detail data, and it must not start the detail tries again.
 */
export function mergeGymClasses(stored: GymClass[], incoming: GymClass[]): GymClass[] {
  const byId = new Map<number, GymClass>();
  for (const c of stored) byId.set(c.id, c);
  for (const next of incoming) {
    const prev = byId.get(next.id);
    if (!prev) {
      byId.set(next.id, next);
      continue;
    }
    const keepDetail = next.detail === 'none' || (prev.detail === 'full' && next.detail !== 'full');
    const merged: GymClass = { ...next, attended: prev.attended || next.attended };
    // A row that does not say if the owner has a place keeps the stored answer.
    if (next.registered === undefined && prev.registered !== undefined) merged.registered = prev.registered;
    if (keepDetail) {
      merged.sections = prev.sections;
      merged.detail = prev.detail;
      merged.detailTries = prev.detailTries;
      if (prev.detailAt) merged.detailAt = prev.detailAt;
      else delete merged.detailAt;
    }
    byId.set(next.id, merged);
  }
  return [...byId.values()].sort((a, b) => b.startAt.localeCompare(a.startAt));
}

// ---- Planned or only on the schedule ----

/**
 * What a class is for the owner on its day. A class on the schedule is not a planned session until the owner says so.
 */
export function classPlan(c: GymClass | null, intent: GymIntent | undefined): GymPlan {
  if (c?.attended) return 'done';
  if (intent === 'no') return 'declined';
  // Only the owner's own "I'm going" makes a class a planned session. A place in StreamFit and a training plan row
  // that names the gym are not a decision to go, so the app does not treat them as one.
  if (intent === 'yes') return 'planned';
  return 'available';
}

const PLAN_GYM_RE = /\b(cross\s?fit|cxfit|gym|wod)\b/i;
const PLAN_NO_GYM_RE = /\b(no|skip|not?|without)\s+(the\s+)?(cross\s?fit|cxfit|gym|wod)\b/i;

/** True when the text of a training plan row calls for the gym ("CrossFit", "gym", "WOD"), and does not say to skip it. */
export function planNamesGym(text: unknown): boolean {
  if (typeof text !== 'string' || !text) return false;
  return PLAN_GYM_RE.test(text) && !PLAN_NO_GYM_RE.test(text);
}

function shiftYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** true for a date that a choice can be stored for: from GYM_INTENT_DAYS.back days before today to .ahead days after. */
export function intentDateOk(date: unknown, today: string): date is string {
  if (typeof date !== 'string' || !OS_DATE_RE.test(date) || !OS_DATE_RE.test(today)) return false;
  // A date that is not on the calendar ('2026-02-31') does not stay.
  if (Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || shiftYmd(date, 0) !== date) return false;
  return date >= shiftYmd(today, -GYM_INTENT_DAYS.back) && date <= shiftYmd(today, GYM_INTENT_DAYS.ahead);
}

/** The stored choices, checked field by field. With `today`, only the dates near today stay. */
export function cleanGymIntents(value: unknown, today?: string): GymIntents {
  const out: GymIntents = {};
  if (!isObj(value)) return out;
  for (const date of Object.keys(value).sort()) {
    const intent = value[date];
    if (!OS_DATE_RE.test(date) || (intent !== 'yes' && intent !== 'no')) continue;
    if (today !== undefined && !intentDateOk(date, today)) continue;
    out[date] = intent;
  }
  return out;
}

// ---- Read side ----

/** Sections for one scaling level: the sections with no level, plus the sections of that level. */
/**
 * The kind of a stored section, corrected for a class that an older sync saved. That sync stored the gym's
 * "STRENGTH/SKILL" part and its notices (a birthday, the list of the week) as a metcon.
 */
export function sectionKindOf(s: GymSection): GymSectionKind {
  if (s.level || s.kind === 'warmup' || s.kind === 'cooldown') return s.kind;
  if (/STIMULUS/i.test(s.title)) return 'info';
  if (isSkillTitle(s.title)) return 'strength';
  const realTimer = !!s.timer?.type && s.timer.type !== 'none';
  if (s.kind === 'metcon' && s.scoreTypes.length === 0 && !s.myScore && !realTimer) return 'info';
  return s.kind;
}

export function sectionsForLevel(c: GymClass, level: GymLevel): GymSection[] {
  const sections = (Array.isArray(c.sections) ? c.sections : []).map((s) => {
    const kind = sectionKindOf(s);
    return kind === s.kind ? s : { ...s, kind };
  });
  const present = sections.map((s) => s.level).filter((l): l is GymLevel => !!l);
  // A class can have fewer than three levels. Then the first level that is present is shown.
  const use = present.includes(level) ? level : present[0];
  return sections.filter((s) => !s.level || s.level === use);
}

const LOWER_LIFT = /squat|deadlift|lunge|clean|snatch|thruster|step[- ]?up/i;
const LEG_MOVE = /squat|lunge|wall ?ball|thruster|box jump|deadlift|clean|snatch|bike|\brun|\brow|burpee|double[- ]under|sled/i;

/** A keyword rule for the load on the legs. null when the programme is not stored. */
export function legLoadOf(c: GymClass, level: GymLevel): LegLoad | null {
  if (c.detail !== 'full') return null;
  const body = (s: GymSection) => `${s.title}\n${s.text}`;
  if (sectionsForLevel(c, level).some((s) => s.kind === 'strength' && LOWER_LIFT.test(body(s)))) return 'heavy';
  if (sectionsForLevel(c, level).some((s) => s.kind === 'metcon' && LEG_MOVE.test(body(s)))) return 'moderate';
  return 'light';
}

/**
 * The load on the legs of one logged session, from what the log knows about it.
 * A gym class with its programme: the class rule above. An in-app strength session: the names of the exercises
 * with a completed set. A Strava session: the athlete's own title and description, which is not a full programme,
 * so text with no leg movement gives null (not known), not 'light'.
 * null for a run, a ride, a walk, yoga and every other kind.
 */
export function entryLegLoad(e: TrainingEntry, level: GymLevel): LegLoad | null {
  if (e.kind !== 'gym' && e.kind !== 'strength') return null;
  const fromClass = e.gym ? legLoadOf(e.gym, level) : null;
  if (fromClass) return fromClass;
  const rows = Array.isArray(e.strength?.rows) ? e.strength.rows : [];
  if (rows.length) {
    // A lower-body lift with a weight on it is heavy. The same lift with body weight is moderate.
    if (rows.some((r) => LOWER_LIFT.test(r.name) && /\d\s*lb/i.test(r.text))) return 'heavy';
    if (rows.some((r) => LOWER_LIFT.test(r.name) || ROW_LEG_MOVE.test(r.name))) return 'moderate';
    return 'light';
  }
  return e.strava ? textLegLoad(`${e.strava.name}. ${e.strava.note ?? ''}`) : null;
}

// Free text of the athlete is not a programme, so these rules are narrower than the class rules:
// whole words only ("clean" in "felt clean" is not a lift), and no "row" or "run" (a row is an upper-body lift in a weight session).
const TEXT_LOWER_LIFT =
  /\b(?:squats?|deadlifts?|lunges?|snatch(?:es)?|thrusters?|step[- ]?ups?|leg press|cleans|clean\s*(?:and|&|\+|n)\s*jerks?|(?:power|hang|squat|barbell|dumbbell|kettlebell|kb)\s+cleans?)\b/i;
const TEXT_LEG_MOVE = /\b(?:wall ?balls?|box jumps?|burpees?|double[- ]unders?|sleds?|(?:assault|air|echo) ?bike|rowing|rower)\b/i;
/** A lift with body weight only. */
const TEXT_NO_LOAD = /\b(?:air|body ?weight|bw)\s+(?:squats?|lunges?|step[- ]?ups?)\b/i;
/** The text says how much: a weight, sets x reps, a rep maximum, or the word itself. */
const TEXT_LOAD = /\d\s*(?:lbs?|kgs?|#)(?![a-z])|\b\d+\s*x\s*\d+\b|\b\d\s*rm\b|\bheavy\b/i;
const TEXT_NEGATION = /\b(?:no|not|none|skip|skipped|skipping|without|instead of|didn'?t|did not|avoid(?:ed)?)\b/i;
/** In-app exercise names: leg work that is not one of the lower-body lifts. */
const ROW_LEG_MOVE = /\b(?:wall ?balls?|box jumps?|jumps?|burpees?|double[- ]unders?|sleds?|bike|leg|calf|calves|glutes?|hamstrings?|hip)\b/i;

/** The leg load that the athlete's own words name. null when they name no leg work. */
export function textLegLoad(text: string): LegLoad | null {
  // A part of the text that says what was left out ("skipped squats") names no work.
  const parts = text.split(/[.!?;,\n]+/).filter((part) => part.trim() && !TEXT_NEGATION.test(part));
  const lifted = parts.some((part) => TEXT_LOWER_LIFT.test(part.replace(new RegExp(TEXT_NO_LOAD.source, 'gi'), ' ')));
  if (lifted && parts.some((part) => TEXT_LOAD.test(part))) return 'heavy';
  if (lifted || parts.some((part) => TEXT_LEG_MOVE.test(part) || TEXT_NO_LOAD.test(part))) return 'moderate';
  return null;
}

/** One line for AI prompts, with no newline. */
export function gymClassLine(c: GymClass, level: GymLevel, max = 200): string {
  if (c.detail !== 'full') return 'programme not available';
  // '|' separates the fields of the line, so the programme text must not contain it.
  const oneLine = (text: string) => text.replace(/\s*\n+\s*/g, ' / ').replace(/\|/g, '/').trim();
  const parts: string[] = [`legs: ${legLoadOf(c, level) ?? 'light'}`];

  const strength = sectionsForLevel(c, level).find((s) => s.kind === 'strength');
  if (strength) {
    const text = oneLine(strength.text).slice(0, 60).trim();
    const label = [oneLine(strength.title), text].filter(Boolean).join(': ');
    if (label) parts.push(`strength: ${label}`);
  }
  const metcon = sectionsForLevel(c, level).find((s) => s.kind === 'metcon');
  if (metcon) {
    const text = oneLine(metcon.text || metcon.title).slice(0, 120).trim();
    if (text) parts.push(`metcon: ${text}`);
  }
  return parts.join(' | ').slice(0, Math.max(0, max)).trim();
}

export function parseGymLevel(value: unknown): GymLevel {
  const level = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return GYM_LEVELS.find((l) => l === level) ?? DEFAULT_GYM_LEVEL;
}

// ---- Token lifetime ----

const DAY_MS = 24 * 60 * 60 * 1000;
/** Under this number of days the page shows the token line in amber. */
export const GYM_TOKEN_SOON_DAYS = 7;

export interface GymTokenView {
  /** unknown: StreamFit gave no end date. soon: under GYM_TOKEN_SOON_DAYS days left. */
  state: 'unknown' | 'ok' | 'soon' | 'expired';
  /** Whole days left. 0 on the last day. */
  days?: number;
  /** For example "Gym token valid until Feb 4, 2027 (42 days)". '' when the end date is not known. */
  text: string;
}

/**
 * The lifetime of the StreamFit token for the Connections panel. expiresAt is GymSyncState.tokenExpiresAt (ISO).
 * nowMs is null before the page has a clock: the text then has the date (in UTC) and no day count.
 */
export function gymTokenView(expiresAt: string | undefined, nowMs: number | null): GymTokenView {
  const end = expiresAt ? Date.parse(expiresAt) : NaN;
  if (!Number.isFinite(end)) return { state: 'unknown', text: '' };
  // Before the page has a clock the date is in UTC, so the server and the browser give the same text.
  // With a clock (in the browser) it is the reader's local date: the token ends on that day for the reader.
  const date = new Date(end).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(nowMs === null ? { timeZone: 'UTC' } : {}),
  });
  if (nowMs === null) return { state: 'ok', text: `Gym token valid until ${date}` };
  if (end <= nowMs) return { state: 'expired', text: `Gym token expired on ${date}. Connect again with the bookmark.` };
  const days = Math.floor((end - nowMs) / DAY_MS);
  const left = days < 1 ? 'less than 1 day' : `${days} ${days === 1 ? 'day' : 'days'}`;
  return {
    state: days < GYM_TOKEN_SOON_DAYS ? 'soon' : 'ok',
    days,
    text: `Gym token valid until ${date} (${left})`,
  };
}

// ---- Connect StreamFit (the bookmark) ----

const TOKEN_PART_RE = /^[A-Za-z0-9_-]{10,200}$/;
/** Printable ASCII with no space. The value goes into a request header. */
const TOKEN_UID_RE = /^[\x21-\x7e]{3,200}$/;
const TOKEN_EXPIRY_RE = /^\d{1,16}$/;

/**
 * The checked body of POST /api/os/gym/token. null when a value has a wrong shape.
 * expiry is optional: digits as text. It comes back as a number (epoch seconds).
 */
export function parseGymTokenInput(value: unknown): (StreamfitTokens & { expiry?: number }) | null {
  if (!isObj(value)) return null;
  const { accessToken, client, uid, expiry } = value;
  if (typeof accessToken !== 'string' || !TOKEN_PART_RE.test(accessToken)) return null;
  if (typeof client !== 'string' || !TOKEN_PART_RE.test(client)) return null;
  if (typeof uid !== 'string' || !TOKEN_UID_RE.test(uid)) return null;
  if (expiry === undefined) return { accessToken, client, uid };
  if (typeof expiry !== 'string' || !TOKEN_EXPIRY_RE.test(expiry)) return null;
  return { accessToken, client, uid, expiry: Number(expiry) };
}

/**
 * The token values of a URL fragment '#a=<access-token>&c=<client>&u=<uid>&e=<expiry>'. The bookmark writes it.
 * null when one of the three values is absent. The shapes are checked with parseGymTokenInput, on the page and on the server.
 */
export function parseGymFragment(hash: string): GymTokenRequest | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const accessToken = params.get('a')?.trim() ?? '';
  const client = params.get('c')?.trim() ?? '';
  const uid = params.get('u')?.trim() ?? '';
  const expiry = params.get('e')?.trim() ?? '';
  if (!accessToken || !client || !uid) return null;
  return { accessToken, client, uid, ...(TOKEN_EXPIRY_RE.test(expiry) ? { expiry } : {}) };
}

/**
 * The javascript: URL of the Connect StreamFit bookmark. The owner clicks it on the StreamFit site.
 * The script reads the four token values of that site and opens the connect page of this app with the values
 * in the URL fragment. A fragment stays in the browser: no server gets it. The script sends the values nowhere else.
 * The browser can record the opened address, with the fragment, in its history list (and in a history sync).
 * The connect page cannot remove that record; it removes the fragment from the address bar only.
 * null when appOrigin is not a plain origin (it goes into the script text).
 */
export function gymBookmarkHref(appOrigin: string): string | null {
  if (!/^https?:\/\/[A-Za-z0-9.\-[\]:]+$/.test(appOrigin)) return null;
  const hosts = STREAMFIT_WEB_HOSTS.map((host) => `'${host}'`).join(',');
  const script = [
    `var m='Open the StreamFit site and sign in first.';`,
    `if([${hosts}].indexOf(location.hostname)<0){alert(m);return}`,
    `var s=localStorage,a=s.getItem('access-token'),c=s.getItem('client'),u=s.getItem('uid'),e=s.getItem('expiry')||'';`,
    `if(!a||!c||!u){alert(m);return}`,
    `var q=encodeURIComponent;`,
    // '\x23' is '#'. A '#' character in the text would start the fragment of the javascript: URL itself.
    `window.open('${appOrigin}${GYM_CONNECT_PATH}\\x23a='+q(a)+'&c='+q(c)+'&u='+q(u)+'&e='+q(e),'_blank','noopener,noreferrer');`,
  ].join('');
  return `javascript:(function(){${script}})();`;
}
