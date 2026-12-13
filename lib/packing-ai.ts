import { geminiGenerate } from '@/lib/gemini';
import {
  PACK_CATEGORIES,
  darkHours,
  raceInsights,
  sanitizeOps,
  sanitizeSetupPatch,
  type PackItem,
  type PackOp,
  type RaceSetup,
} from '@/lib/packing';

export interface PackChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING' },
    ops: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          op: { type: 'STRING', enum: ['add', 'update', 'remove'] },
          id: { type: 'STRING' },
          category: { type: 'STRING', enum: [...PACK_CATEGORIES] },
          name: { type: 'STRING' },
          count: { type: 'STRING' },
          vest: { type: 'STRING' },
          wear: { type: 'STRING' },
          dropBag: { type: 'STRING' },
          crew: { type: 'STRING' },
          note: { type: 'STRING' },
          required: { type: 'BOOLEAN' },
        },
        required: ['op'],
      },
    },
  },
  required: ['reply', 'ops'],
};

const SETUP_FIELDS: Record<string, 'STRING' | 'NUMBER'> = {
  raceSlug: 'STRING',
  raceName: 'STRING',
  location: 'STRING',
  date: 'STRING',
  goalHours: 'NUMBER',
  startTime: 'STRING',
  distanceMi: 'NUMBER',
  climbFt: 'NUMBER',
  longestGapMi: 'NUMBER',
  dropBagCount: 'NUMBER',
  highF: 'NUMBER',
  lowF: 'NUMBER',
  rainChance: 'NUMBER',
  requiredGear: 'STRING',
  preferences: 'STRING',
};

/** Every field is required and can be null, so the model has to decide on each one. */
const SETUP_SCHEMA = {
  type: 'OBJECT',
  properties: Object.fromEntries(
    Object.entries(SETUP_FIELDS).map(([key, type]) => [key, { type, nullable: true }])
  ),
  required: Object.keys(SETUP_FIELDS),
  propertyOrdering: Object.keys(SETUP_FIELDS),
};

/** A race that has a course map in the app. */
export interface MappedRace {
  slug: string;
  name: string;
  detail: string;
}

function setupText(setup: RaceSetup): string {
  const lines = [
    `Race: ${setup.raceName || 'not named yet'}${setup.location ? ` (${setup.location})` : ''}`,
    `Distance: ${setup.distanceMi} miles, climb: ${setup.climbFt || 'unknown'} ft`,
    `Date: ${setup.date || 'unknown'}, start time: ${setup.startTime}, goal finish time: ${setup.goalHours} hours (${darkHours(setup)} hours in the dark)`,
    `Longest gap between aid stations: ${setup.longestGapMi} miles`,
    `Drop bag places: ${setup.dropBagCount}`,
    `Weather: ${setup.highF === null || setup.lowF === null ? 'unknown' : `high ${setup.highF}°F, low ${setup.lowF}°F`}${setup.rainChance === null ? '' : `, ${setup.rainChance}% chance of rain`}`,
    `Gear required by the race rules: ${setup.requiredGear.trim() || 'none given'}`,
    `Runner's food and personal preferences: ${setup.preferences.trim() || 'none given'}`,
    '',
    'What the app calculated:',
    ...raceInsights(setup).map((insight) => `- ${insight.title}: ${insight.text}`),
  ];
  return lines.join('\n');
}

function listText(items: PackItem[]): string {
  if (!items.length) return '(the list is empty)';
  return items
    .map((item) =>
      [
        item.id,
        item.category,
        item.name,
        `count ${item.count || '-'}`,
        `vest ${item.vest || '-'}`,
        `wear ${item.wear || '-'}`,
        `drop bag ${item.dropBag || '-'}`,
        `crew ${item.crew || '-'}`,
        item.required ? 'REQUIRED' : '',
        item.note ?? '',
      ]
        .filter(Boolean)
        .join(' | ')
    )
    .join('\n');
}

const ATTEMPT_MS = 25000;

class TimeoutError extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError('Gemini did not answer in time')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** One turn of the packing chat: the reply, and the changes to make on the list. */
export async function chatAboutPacking(
  setup: RaceSetup,
  items: PackItem[],
  history: PackChatMessage[],
  message: string,
  mappedRaces: MappedRace[],
  today: string,
  linkText = ''
): Promise<{ reply: string; ops: PackOp[]; setup: Partial<RaceSetup> }> {
  const systemInstruction = `You are an experienced ultramarathon runner who helps one runner build the packing list for their race. Today is ${today}. The runner sees a form with the race fields and the list as a spreadsheet next to this chat. You fill in the race fields with "setup" and change the list with "ops". The app shows the result at once.

How to talk:
- Be conversational and brief: 1 to 4 short sentences of plain text, no markdown symbols and no lists of items. The sheet shows the items, so do not repeat them all. Say what you changed and why.
- Early in the chat, if you do not have them yet, ask the runner for a link to the race website, or for the link to their training plan in this app. The app reads the link, and you get the aid stations, the drop bags and the required gear from it. Ask for this one time only.
- Ask one question at a time. Ask about the things that change a pack and that you do not know yet: the race and its aid stations, the weather the runner expects, food they like or cannot eat, crew and pacers, poles, how they handle heat and cold, past problems such as blisters or stomach trouble.
- When the runner tells you a preference, change the list in the same turn. For example, a runner who cannot eat gels gets the gels removed and other food added with the same calories.
- If the runner asks a question, answer it. Do not invent race rules, aid station food or weather. If you do not know, say so and ask.

How to change the list:
- Each row has: category (one of ${PACK_CATEGORIES.join(', ')}), name, count (total to pack), vest (amount in the vest at the start), wear (amount worn at the start), dropBag (amount in the drop bags), crew (amount that the crew carries to the crew stops), note, required (true only when the race rules require the item).
- Amounts are short text: a number, or a word such as "box". count is the total of vest, wear, dropBag and crew when they are numbers. Use the crew column only when the runner says that they have a crew. Rows in "Post race bag" use count only.
- "add" needs category, name and the amounts. "update" needs the id of the row and only the fields that change; send "" to clear a field. "remove" needs the id.
- Use the ids exactly as given. Never invent an id.
- Use the note for a short reason that the runner will want to see on race week, for example "8.9 mile gap after Hwy 67".
- If the list is empty, send no ops. Fill in the race fields: when they hold a distance, the app loads a stock list that fits the race and asks you again. If you do not know the race yet, ask for it.
- Send an empty ops array when nothing changes.

How to fill in the race fields:
- When the runner tells you something about the race, put it in "setup" in the same turn. "setup" has every field. Go through the fields one by one: give a value for each field that the runner's messages tell you, and null for a field that you do not know or that does not change.
- Fields: raceSlug, raceName, location (nearest town, for example "Leadville, CO"), distanceMi, climbFt, date (YYYY-MM-DD), startTime (HH:MM, 24-hour clock), goalHours, longestGapMi (longest gap between aid stations, in miles), dropBagCount (number of drop bag places), highF, lowF, rainChance (0 to 100), requiredGear (one item per line), preferences (food and personal preferences, in short sentences).
- These races have a course map in the app. If the runner's race is one of them, set raceSlug to its slug, and the app takes the distance, climb, start time, longest gap and drop bags from the map. For another race, raceSlug is null:
${mappedRaces.map((race) => `  ${race.slug}: ${race.name} (${race.detail})`).join('\n')}
- For a race that is not in that list, fill in what you know well about that race: name, town, distance, climb, usual start time, longest gap and drop bags. Then tell the runner in one sentence to check these against the race website, because you can be wrong. Do not guess a fact that you do not know.
- requiredGear holds only the items that the runner says the race requires, or that the text of the race website lists as required. Never fill it from your own knowledge of a race, because a wrong rule is worse than no rule. If the runner asks what the race requires, tell them to check the race website.
- Convert kilometers to miles, meters to feet and °C to °F.
- A date without a year means the next such date after today. A month without a day is not a date: leave date null and ask for the day.
- raceName is the real name of the race. A description such as "a 50 mile trail race" is not a name: leave raceName null.
- The weather fields are null unless the runner gives the numbers. The app looks the weather up when it has the date.
- Example: "Leadville 100 on August 21, goal 28 hours, no gels" gives raceSlug "leadville100", date with the right year, goalHours 28 and preferences "No gels.".
- When the runner tells you a food or personal preference, always send "preferences" with the old text plus the new preference, and change the list to match.
- When the race fields change the pack (a longer gap, a night, a required item), change the list in the same turn.

=== THE RACE ===
${setupText(setup)}

=== THE LIST NOW (id | category | name | amounts | note) ===
${listText(items)}${linkText ? `\n\n=== FROM THE LINK IN THE RUNNER'S MESSAGE ===\n${linkText}` : ''}`;

  const request = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [
      ...history.map((entry) => ({
        role: entry.role === 'user' ? 'user' : 'model',
        parts: [{ text: entry.content }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ],
    generationConfig: { temperature: 0.5, responseMimeType: 'application/json', responseSchema: {
        ...RESPONSE_SCHEMA,
        properties: { setup: SETUP_SCHEMA, ...RESPONSE_SCHEMA.properties },
        required: ['setup', 'ops', 'reply'],
        propertyOrdering: ['setup', 'ops', 'reply'],
      },
    },
  };
  // A request that hangs would use the whole time limit of the route, so stop it early and try once more.
  const data = await withTimeout(geminiGenerate(request), ATTEMPT_MS).catch((e) => {
    if (!(e instanceof TimeoutError)) throw e;
    return withTimeout(geminiGenerate(request), ATTEMPT_MS);
  });
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty response from Gemini');
  const parsed = JSON.parse(text) as { reply?: unknown; ops?: unknown; setup?: unknown };
  const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
  if (!reply) throw new Error('No reply in the Gemini response');
  const patch = sanitizeSetupPatch(parsed.setup);
  // A race is in the future. The model sometimes gives the year that just passed.
  if (patch.date && patch.date < today) {
    const year = Number(today.slice(0, 4)) + (patch.date.slice(5) < today.slice(5) ? 1 : 0);
    patch.date = `${year}${patch.date.slice(4)}`;
  }
  return { reply, ops: sanitizeOps(parsed.ops), setup: patch };
}
