import { geminiGenerate } from '@/lib/gemini';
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

export interface PlanSetupChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface PlanSetupChatResult {
  reply: string;
  /** Only the fields that change. */
  fields: Partial<PlanSetupFields>;
  /** True when the model filled in the race date from the race name, not from the runner. */
  raceDateGuessed: boolean;
}

const FIELD_KEYS = Object.keys(FIELD_LABELS) as PlanSetupKey[];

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
    raceDateGuessed: { type: 'BOOLEAN' },
    reply: { type: 'STRING' },
  },
  required: ['fields', 'raceDateGuessed', 'reply'],
  propertyOrdering: ['fields', 'raceDateGuessed', 'reply'],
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

/** A link counts only when the runner typed it. */
function runnerTypedLink(url: string, runnerText: string): boolean {
  const bare = url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
  return bare.length > 3 && runnerText.toLowerCase().includes(bare);
}

/**
 * The fields to copy into the form: valid values that differ from the form
 * now. A link is kept only when the runner typed it.
 */
export function pickChanges(raw: unknown, form: PlanSetupFields, runnerText: string, today: string): Partial<PlanSetupFields> {
  const sanitized = sanitizePlanSetup(raw, today);
  const fields: Partial<PlanSetupFields> = {};
  for (const key of Object.keys(sanitized) as PlanSetupKey[]) {
    if (key === 'raceUrl' && !runnerTypedLink(sanitized.raceUrl ?? '', runnerText)) continue;
    if (!sameValue(sanitized[key], form[key])) (fields as Record<string, unknown>)[key] = sanitized[key];
  }
  return fields;
}

/** One turn of the plan setup chat: the reply, and the form fields to fill in. */
export async function chatAboutPlanSetup(
  form: PlanSetupFields,
  history: PlanSetupChatMessage[],
  message: string,
  today: string
): Promise<PlanSetupChatResult> {
  const systemInstruction = `You help a runner fill in the form that creates their running training plan. The runner sees the form under this chat. You fill in form fields with "fields", and the app copies them into the form at once. The runner checks the form and presses "Generate my plan" to make the plan.

Today is ${today}.

=== HOW TO FILL IN "fields" ===
- "fields" has every form field. For each field, send the new value, or "" (an empty array for preferredDays) when the field does not change.
- Fill in every field that the runner's latest message gives you, not only the first one. Read the message again and check each field before you write the reply.
- Use only what the runner tells you. Never invent facts about the runner or the race.
- A field that you do not change keeps its value. You cannot clear a field.

The fields:
- firstName, lastName, age (a whole number), gender (${GENDERS.join(', ')}): only if the runner gives them. Do not ask for them.
- raceName: the race's name, for example "Chicago Marathon".
- raceDate: YYYY-MM-DD, not before today. Work out dates such as "May 8" or "next October" from today: use the next such date in the future. If the runner names a race but not its date, you may fill in the date of its next edition if you are sure of it, and set raceDateGuessed to true. If you are not sure, leave raceDate as "" and ask for the date.
- distance: one of ${DISTANCES.join(', ')}. 26.2 miles is Marathon, 13.1 miles is Half Marathon, 31 miles is 50K, a 50 miler is 50 Mile. For a distance not in the list, use the closest one and say so.
- planWeeks: a whole number from 4 to 52, only when the runner asks for a plan of a certain length.
- raceUrl: only a link that the runner typed. Never make up or look up a link.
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
- injuriesOrLimitations: short text in the runner's words, for example "left knee sore on downhills".
- additionalInfo: useful context that has no field, for example work travel or a vacation week. Send the whole new text and keep what is there already.

Example. Today is 2026-12-12 and the form is blank. The runner writes: "Half marathon on March 14. I run 20 miles a week over 3 days, long run Saturday, and want to go under 2 hours. My Achilles is sore." Then fields has raceDate "2027-03-14", distance "Half Marathon", currentWeeklyMiles "20 mi", trainingDaysPerWeek "3", longRunDay "Sat", goal "PR / time goal", targetTime "under 2 hours", injuriesOrLimitations "sore Achilles", and "" for all the other fields.

=== HOW TO WRITE "reply" ===
- Be friendly and brief: 1 to 3 short sentences of plain text, no markdown and no lists.
- Say in a few words what you filled in. Name only fields that you really filled in this turn.
- If raceDate is still blank, ask for the race date. Do not tell the runner to generate the plan yet.
- If you filled in a guessed race date, ask the runner to check it on the race website.
- Otherwise, ask one question about the most useful field that is still blank, in this order: distance, race name, weekly mileage, days per week and long run day, goal or target time, injuries or limitations.
- When raceDate and distance are filled in, also say that the runner can press "Generate my plan" now or tell you more.
- Do not write the training plan or give long training advice here. A short answer to a question is fine.

=== THE FORM NOW ===
${formText(form)}`;

  const data = await geminiGenerate({
    systemInstruction: { parts: [{ text: systemInstruction }] },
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
  const parsed = JSON.parse(text) as { reply?: unknown; fields?: unknown; raceDateGuessed?: unknown };
  const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
  if (!reply) throw new Error('No reply in the Gemini response');

  const runnerText = [...history.filter((m) => m.role === 'user').map((m) => m.content), message].join('\n');
  const fields = pickChanges(parsed.fields, form, runnerText, today);
  return { reply, fields, raceDateGuessed: parsed.raceDateGuessed === true && !!fields.raceDate };
}
