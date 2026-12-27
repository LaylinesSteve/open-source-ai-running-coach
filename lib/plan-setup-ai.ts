import { geminiGenerate, GeminiLimitError } from '@/lib/gemini';
import {
  DISTANCES,
  FIELD_LABELS,
  GENDERS,
  GOALS,
  SURFACES,
  TIMES_OF_DAY,
  sanitizePlanSetup,
  type PlanSetupFields,
  type PlanSetupKey,
} from '@/lib/plan-setup';
import { lookUpRace, type RaceLookup } from '@/lib/race-lookup';

export interface PlanSetupChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface PlanSetupChatResult {
  reply: string;
  /** Only the fields that change. */
  fields: Partial<PlanSetupFields>;
  /** True when the race date came from a lookup or the model, not from the runner. */
  raceDateGuessed: boolean;
  /** The race that was looked up on the web for this reply, if any. */
  lookedUp?: { name: string; website: string };
}

const FIELD_KEYS = Object.keys(FIELD_LABELS) as PlanSetupKey[];

/**
 * The order in which the chat asks about blank fields. planWeeks is left out:
 * blank means automatic. raceUrl comes from a lookup, so it is asked late.
 */
const ASK_ORDER: PlanSetupKey[] = [
  'raceDate',
  'distance',
  'raceName',
  'currentWeeklyMiles',
  'trainingDaysPerWeek',
  'preferredDays',
  'longRunDay',
  'goal',
  'targetTime',
  'runThisDistanceBefore',
  'injuriesOrLimitations',
  'trailVsRoad',
  'preferredTimeOfDay',
  'crossTraining',
  'crossTrainingType',
  'firstName',
  'raceUrl',
  'age',
  'gender',
  'additionalInfo',
];

/** Blank fields in asking order. Fields that do not apply are left out. */
export function blankFields(form: PlanSetupFields): PlanSetupKey[] {
  return ASK_ORDER.filter((key) => {
    if (key === 'crossTrainingType' && form.crossTraining !== 'yes') return false;
    if (key === 'targetTime' && form.goal && form.goal !== 'PR / time goal') return false;
    const v = form[key];
    return Array.isArray(v) ? v.length === 0 : !v;
  });
}

/**
 * Every field is required and "" means "no change". When the model must write
 * each key, it fills in all that the runner said, not only the first few.
 * The fields come before the reply, so the reply describes what was filled in.
 */
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    fields: {
      type: 'OBJECT',
      properties: Object.fromEntries(
        FIELD_KEYS.map((key) => [
          key,
          key === 'preferredDays' ? { type: 'ARRAY', items: { type: 'STRING' } } : { type: 'STRING' },
        ])
      ),
      required: FIELD_KEYS,
      propertyOrdering: FIELD_KEYS,
    },
    raceToLookUp: { type: 'STRING' },
    raceDateGuessed: { type: 'BOOLEAN' },
    reply: { type: 'STRING' },
  },
  required: ['fields', 'raceToLookUp', 'raceDateGuessed', 'reply'],
  propertyOrdering: ['fields', 'raceToLookUp', 'raceDateGuessed', 'reply'],
};

function formText(form: PlanSetupFields): string {
  return FIELD_KEYS.map((key) => {
    const value = form[key];
    const shown = Array.isArray(value) ? value.join(', ') : value;
    return `${key} (${FIELD_LABELS[key]}): ${shown || '(blank)'}`;
  }).join('\n');
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function bareUrl(url: string): string {
  return url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
}

/** A link counts only when the runner typed it, or a lookup found it and it opened. */
function allowedLink(url: string, runnerText: string, checkedUrls: string[]): boolean {
  const bare = bareUrl(url);
  if (bare.length <= 3) return false;
  return runnerText.toLowerCase().includes(bare) || checkedUrls.some((u) => bareUrl(u) === bare);
}

/** The fields to copy into the form: valid values that differ from the form now. */
export function pickChanges(
  raw: unknown,
  form: PlanSetupFields,
  runnerText: string,
  today: string,
  checkedUrls: string[] = []
): Partial<PlanSetupFields> {
  const sanitized = sanitizePlanSetup(raw, today);
  const fields: Partial<PlanSetupFields> = {};
  for (const key of Object.keys(sanitized) as PlanSetupKey[]) {
    if (key === 'raceUrl' && !allowedLink(sanitized.raceUrl ?? '', runnerText, checkedUrls)) continue;
    if (!sameValue(sanitized[key], form[key])) (fields as Record<string, unknown>)[key] = sanitized[key];
  }
  return fields;
}

/**
 * "Anything else" is the runner's own notes. On a turn with a race lookup,
 * take it from the answer made before the search, so that race facts from
 * the search do not go into it.
 */
export function keepRunnerNotes(fields: unknown, before: unknown): unknown {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return fields;
  const notes = before && typeof before === 'object' ? (before as Record<string, unknown>).additionalInfo : '';
  return { ...(fields as Record<string, unknown>), additionalInfo: typeof notes === 'string' ? notes : '' };
}

function lookupText(lookup: RaceLookup | null, query: string): string {
  if (!lookup) {
    return `A web search for "${query}" found nothing. Do not fill in a date or link for it. Tell the runner that you could not find the race, and ask for the date.`;
  }
  return [
    `A web search for "${query}" found:`,
    `Name: ${lookup.name}`,
    `Next date: ${lookup.date || 'not announced yet'}`,
    `Place: ${lookup.location || 'unknown'}`,
    `Distances: ${lookup.distances.join(', ') || 'unknown'}`,
    `Website: ${lookup.website || 'none found'}`,
    `Notes: ${lookup.notes || 'none'}`,
    '',
    'Use these facts in this turn:',
    '- Fill in raceName, and raceDate when the next date is given. Set raceDateGuessed to true when raceDate comes from this search.',
    '- Fill in raceUrl with the website, if one is given.',
    '- If the race has one distance, or the runner said which one, fill in distance. If it has more than one and the runner did not say, ask which one.',
    '- Do not put the place or the notes in additionalInfo. That field is only for what the runner tells you.',
    '- In the reply, say what you found (name, date, place) and ask the runner to check the date on the race website.',
    '- Set raceToLookUp to "".',
  ].join('\n');
}

function systemPrompt(form: PlanSetupFields, today: string, lookup?: string): string {
  const blanks = blankFields(form);
  const blankText = blanks.length
    ? blanks.map((key) => `${key} (${FIELD_LABELS[key]})`).join(', ')
    : 'none, the form is complete';

  return `You help a runner fill in the form that creates their running training plan. The runner sees the form under this chat. You fill in form fields with "fields", and the app copies them into the form at once. The runner checks the form and presses "Generate my plan" to make the plan.

Today is ${today}.

=== HOW TO FILL IN "fields" ===
- "fields" has every form field. For each field, send the new value, or "" (an empty array for preferredDays) when the field does not change.
- Fill in every field that the runner's latest message gives you, not only the first one. Read the message again and check each field before you write the reply.
- Use only what the runner tells you and what a race lookup finds. Never invent facts about the runner or the race.
- A field that you do not change keeps its value. You cannot clear a field.

The fields:
- firstName, lastName: the runner's name. age: a whole number. gender: one of ${GENDERS.join(', ')}.
- raceName: the race's name, for example "Chicago Marathon".
- raceDate: YYYY-MM-DD, not before today. Work out dates such as "May 8" or "next October" from today: use the next such date in the future.
- distance: one of ${DISTANCES.join(', ')}. 26.2 miles is Marathon, 13.1 miles is Half Marathon, 31 miles is 50K, a 50 miler is 50 Mile. For a distance not in the list, use the closest one and say so.
- raceMiles: only for an ultra: the exact length in miles, a number such as "34", when the runner gives a length that is not the usual one of the distance. When the form has a raceMiles and the runner describes another ultra, send the length of the new race, for example "31" for a plain 50K. Do not put the length in additionalInfo. Do not ask about this field.
- planWeeks: a whole number from 4 to 52, only when the runner asks for a plan of a certain length.
- raceUrl: a link that the runner typed, or the website from a race lookup. Never make up a link.
- goal: one of ${GOALS.join('; ')}. A runner with a finish time goal gets "PR / time goal".
- targetTime: the time goal in the runner's words, for example "under 4 hours".
- trainingDaysPerWeek: a whole number from 2 to 7.
- preferredDays: the days the runner can run, from Mon, Tue, Wed, Thu, Fri, Sat, Sun.
- longRunDay: one of Mon, Tue, Wed, Thu, Fri, Sat, Sun.
- currentWeeklyMiles: short text, for example "25 mi" or "40 km".
- preferredTimeOfDay: one of ${TIMES_OF_DAY.join(', ')}.
- trailVsRoad: one of ${SURFACES.join(', ')}.
- runThisDistanceBefore, crossTraining: "yes" or "no".
- crossTrainingType: short text, for example "cycling".
- injuriesOrLimitations: short text in the runner's words, for example "left knee sore on downhills". "none" is a valid answer.
- additionalInfo: context from the runner that has no field, for example work travel or a vacation week. Use only what the runner tells you, never facts from a race lookup. Send the whole new text and keep what is there already.

Example. Today is 2026-12-12 and the form is blank. The runner writes: "Half marathon on March 14. I run 20 miles a week over 3 days, long run Saturday, and want to go under 2 hours. My Achilles is sore." Then fields has raceDate "2027-03-14", distance "Half Marathon", currentWeeklyMiles "20 mi", trainingDaysPerWeek "3", longRunDay "Sat", goal "PR / time goal", targetTime "under 2 hours", injuriesOrLimitations "sore Achilles", and "" for all the other fields.

=== LOOKING UP A RACE ===
- raceToLookUp: when the runner names a specific race (by name, not only a distance) and you do not have its date or website yet, put the race name here, with the year or place if the runner gave them, for example "Chicago Marathon 2027". The app then searches the web and asks you again with the results. Otherwise send "".
- Never guess a race date from memory. Look the race up, or ask the runner.
- When you set raceToLookUp, write the reply for the case that the search finds nothing: ask the runner for the race date.

=== HOW TO WRITE "reply" ===
- Be friendly and brief: 1 to 3 short sentences of plain text, no markdown and no lists.
- Say in a few words what you filled in. Name only fields that you really filled in this turn.
- Then ask the next question. Keep asking until every field is filled in or the runner skips it. Ask about the first field in BLANK FIELDS that you have not asked about yet. You may ask about two or three closely related fields in one question, for example days per week, best days and long run day.
- If the runner skips a question, says "skip" or does not know, do not ask about that field again. Go on to the next one.
- firstName, age and gender are optional: say so when you ask.
- If raceDate is still blank, ask for it first. Do not tell the runner to generate the plan yet.
- When raceDate is filled in, also remind the runner, now and then, that they can press "Generate my plan" at any time.
- When BLANK FIELDS is empty, or the runner skipped all that is left, say that the form is complete and that they can press "Generate my plan".
- Do not write the training plan or give long training advice here. A short answer to a question is fine.

=== BLANK FIELDS, IN ASKING ORDER (before this turn) ===
${blankText}

=== THE FORM NOW ===
${formText(form)}${lookup ? `\n\n=== RACE LOOKUP ===\n${lookup}` : ''}`;
}

interface ModelAnswer {
  reply: string;
  fields: unknown;
  raceToLookUp: string;
  raceDateGuessed: boolean;
}

async function ask(
  form: PlanSetupFields,
  history: PlanSetupChatMessage[],
  message: string,
  today: string,
  lookup?: string
): Promise<ModelAnswer> {
  const data = await geminiGenerate({
    systemInstruction: { parts: [{ text: systemPrompt(form, today, lookup) }] },
    contents: [
      ...history.map((entry) => ({
        role: entry.role === 'user' ? 'user' : 'model',
        parts: [{ text: entry.content }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA },
  });
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty response from Gemini');
  const parsed = JSON.parse(text) as Record<string, unknown>;
  const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
  if (!reply) throw new Error('No reply in the Gemini response');
  return {
    reply,
    fields: parsed.fields,
    raceToLookUp: typeof parsed.raceToLookUp === 'string' ? parsed.raceToLookUp.trim().slice(0, 200) : '',
    raceDateGuessed: parsed.raceDateGuessed === true,
  };
}

/**
 * One turn of the plan setup chat: the reply, and the form fields to fill in.
 * When the runner names a race, the race is looked up on the web first, and
 * the model answers again with what the search found.
 */
export async function chatAboutPlanSetup(
  form: PlanSetupFields,
  history: PlanSetupChatMessage[],
  message: string,
  today: string
): Promise<PlanSetupChatResult> {
  const runnerText = [...history.filter((m) => m.role === 'user').map((m) => m.content), message].join('\n');
  const first = await ask(form, history, message, today);
  let answer = first;
  let lookedUp: RaceLookup | null = null;
  const raceKnown = !!form.raceDate && !!form.raceUrl;

  if (answer.raceToLookUp && !raceKnown) {
    try {
      lookedUp = await lookUpRace(answer.raceToLookUp, today);
      const second = await ask(form, history, message, today, lookupText(lookedUp, first.raceToLookUp));
      answer = { ...second, fields: keepRunnerNotes(second.fields, first.fields) };
    } catch (e) {
      // Keep the first answer when the search or the second answer fails.
      if (!(e instanceof GeminiLimitError)) {
        console.error('Race lookup failed:', e instanceof Error ? e.message : 'unknown error');
      }
      lookedUp = null;
    }
  }

  const fields = pickChanges(answer.fields, form, runnerText, today, lookedUp?.website ? [lookedUp.website] : []);
  return {
    reply: answer.reply,
    fields,
    raceDateGuessed: answer.raceDateGuessed && !!fields.raceDate,
    ...(lookedUp ? { lookedUp: { name: lookedUp.name, website: lookedUp.website } } : {}),
  };
}
