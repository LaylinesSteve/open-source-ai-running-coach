import { geminiGenerate } from '@/lib/gemini';
import {
  DAYS,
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
  fields: Partial<PlanSetupFields>;
  /** True when the model filled in the race date from the race name, not from the runner. */
  raceDateGuessed: boolean;
}

const STRING = { type: 'STRING' };
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: STRING,
    raceDateGuessed: { type: 'BOOLEAN' },
    fields: {
      type: 'OBJECT',
      properties: {
        firstName: STRING,
        lastName: STRING,
        age: { type: 'INTEGER' },
        gender: { type: 'STRING', enum: [...GENDERS] },
        raceName: STRING,
        raceDate: { type: 'STRING', description: 'YYYY-MM-DD' },
        planWeeks: { type: 'INTEGER' },
        distance: { type: 'STRING', enum: DISTANCES },
        raceUrl: STRING,
        goal: { type: 'STRING', enum: [...GOALS] },
        targetTime: STRING,
        trainingDaysPerWeek: { type: 'INTEGER' },
        preferredDays: { type: 'ARRAY', items: { type: 'STRING', enum: [...DAYS] } },
        longRunDay: { type: 'STRING', enum: [...DAYS] },
        currentWeeklyMiles: STRING,
        preferredTimeOfDay: { type: 'STRING', enum: [...TIMES_OF_DAY] },
        trailVsRoad: { type: 'STRING', enum: [...SURFACES] },
        runThisDistanceBefore: { type: 'BOOLEAN' },
        crossTraining: { type: 'BOOLEAN' },
        crossTrainingType: STRING,
        injuriesOrLimitations: STRING,
        additionalInfo: STRING,
      },
    },
  },
  required: ['reply', 'fields'],
};

function formText(form: PlanSetupFields): string {
  return (Object.keys(FIELD_LABELS) as PlanSetupKey[])
    .map((key) => {
      const value = form[key];
      const shown = Array.isArray(value) ? value.join(', ') : value;
      return `${key} (${FIELD_LABELS[key]}): ${shown || '(blank)'}`;
    })
    .join('\n');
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

How to talk:
- Be friendly and brief: 1 to 3 short sentences of plain text, no markdown and no lists.
- Say in a few words what you filled in. Do not repeat every value; the runner sees the form.
- Ask one question at a time, about the most useful thing that is still blank. Ask in this order: race date and distance, the race name, current weekly mileage, days per week and long run day, goal or target time, injuries or limitations.
- Only the race date is required. When the form has a race date and a distance, tell the runner that they can press "Generate my plan" now or tell you more.
- Do not ask for name, age or gender, but fill them in if the runner gives them.
- Do not write the training plan or give long training advice here. The plan comes after the form. A short answer to a question is fine.

How to fill in the form:
- Send only the fields that change. Leave out every field that you do not change.
- Use only what the runner tells you. Never invent facts about the runner, such as mileage, injuries or goals.
- raceDate is YYYY-MM-DD and must not be before today. Work out dates such as "May 8" or "next October" from today's date: use the next date in the future.
- If the runner names a race but does not give the date, you may fill in the date of its next edition if you know it. Then set raceDateGuessed to true and ask the runner to check the date on the race website. If you are not sure of the date, ask for it.
- distance is one of: ${DISTANCES.join(', ')}. For example, 26.2 miles is Marathon, 13.1 miles is Half Marathon, 31 miles is 50K and a 50 miler is 50 Mile. For a distance that is not in the list, use the closest one and say so.
- goal is one of: ${GOALS.join('; ')}. targetTime is the runner's words, for example "under 4 hours".
- planWeeks: only when the runner asks for a plan of a certain length (4 to 52 weeks). If it is blank, the plan runs from this week through race week.
- Days are Mon, Tue, Wed, Thu, Fri, Sat, Sun. preferredDays are the days the runner can run. trainingDaysPerWeek is 2 to 7.
- currentWeeklyMiles is short text, for example "25 mi" or "40 km".
- runThisDistanceBefore and crossTraining are true or false. crossTrainingType is short text, for example "cycling".
- injuriesOrLimitations is short text in the runner's words.
- additionalInfo is for useful context that has no field, for example work travel or a vacation week. Send the whole new text, and keep what is there already.
- raceUrl only when the runner gives a link.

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
    generationConfig: { temperature: 0.3, responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA },
  });
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty response from Gemini');
  const parsed = JSON.parse(text) as { reply?: unknown; fields?: unknown; raceDateGuessed?: unknown };
  const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
  if (!reply) throw new Error('No reply in the Gemini response');
  const fields = sanitizePlanSetup(parsed.fields, today);
  return { reply, fields, raceDateGuessed: parsed.raceDateGuessed === true && !!fields.raceDate };
}
