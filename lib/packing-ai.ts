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

const SETUP_SCHEMA = {
  type: 'OBJECT',
  properties: {
    raceSlug: { type: 'STRING' },
    raceName: { type: 'STRING' },
    location: { type: 'STRING' },
    distanceMi: { type: 'NUMBER' },
    climbFt: { type: 'NUMBER' },
    date: { type: 'STRING' },
    startTime: { type: 'STRING' },
    goalHours: { type: 'NUMBER' },
    longestGapMi: { type: 'NUMBER' },
    dropBagCount: { type: 'NUMBER' },
    highF: { type: 'NUMBER' },
    lowF: { type: 'NUMBER' },
    rainChance: { type: 'NUMBER' },
    requiredGear: { type: 'STRING' },
    preferences: { type: 'STRING' },
  },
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

/** One turn of the packing chat: the reply, and the changes to make on the list. */
export async function chatAboutPacking(
  setup: RaceSetup,
  items: PackItem[],
  history: PackChatMessage[],
  message: string,
  mappedRaces: MappedRace[],
  today: string
): Promise<{ reply: string; ops: PackOp[]; setup: Partial<RaceSetup> }> {
  const systemInstruction = `You are an experienced ultramarathon runner who helps one runner build the packing list for their race. Today is ${today}. The runner sees a form with the race fields and the list as a spreadsheet next to this chat. You fill in the race fields with "setup" and change the list with "ops". The app shows the result at once.

How to talk:
- Be conversational and brief: 1 to 4 short sentences of plain text, no markdown symbols and no lists of items. The sheet shows the items, so do not repeat them all. Say what you changed and why.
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
- When the runner tells you something about the race, put it in "setup" in the same turn. Send only the fields that you learned or that change. Leave out the fields that you do not know.
- Fields: raceSlug, raceName, location (nearest town, for example "Leadville, CO"), distanceMi, climbFt, date (YYYY-MM-DD), startTime (HH:MM, 24-hour clock), goalHours, longestGapMi (longest gap between aid stations, in miles), dropBagCount (number of drop bag places), highF, lowF, rainChance (0 to 100), requiredGear (one item per line), preferences (food and personal preferences, in short sentences).
- These races have a course map in the app. If the runner's race is one of them, send its raceSlug. The app then fills in the name, town, distance, climb, start time, longest gap and drop bags from the map, so leave those seven fields out. Still send every other field that the runner gave you, such as date, goalHours, requiredGear and preferences:
${mappedRaces.map((race) => `  ${race.slug}: ${race.name} (${race.detail})`).join('\n')}
- For another race, leave raceSlug out and fill in what you know well about that race: name, town, distance, climb, usual start time, longest gap, drop bags and required gear. Then tell the runner in one sentence to check these against the race website, because you can be wrong. Do not guess a fact that you do not know.
- Convert kilometers to miles, meters to feet and °C to °F.
- A date without a year means the next such date after today.
- Leave the weather fields out unless the runner gives the numbers. The app looks the weather up when it has the date.
- When the runner tells you a food or personal preference, always send "preferences" with the old text plus the new preference, and change the list to match.
- When the race fields change the pack (a longer gap, a night, a required item), change the list in the same turn.

=== THE RACE ===
${setupText(setup)}

=== THE LIST NOW (id | category | name | amounts | note) ===
${listText(items)}`;

  const data = await geminiGenerate({
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [
      ...history.map((entry) => ({
        role: entry.role === 'user' ? 'user' : 'model',
        parts: [{ text: entry.content }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ],
    generationConfig: { temperature: 0.5, responseMimeType: 'application/json', responseSchema: { ...RESPONSE_SCHEMA, properties: { ...RESPONSE_SCHEMA.properties, setup: SETUP_SCHEMA } } },
  });
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty response from Gemini');
  const parsed = JSON.parse(text) as { reply?: unknown; ops?: unknown; setup?: unknown };
  const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
  if (!reply) throw new Error('No reply in the Gemini response');
  return { reply, ops: sanitizeOps(parsed.ops), setup: sanitizeSetupPatch(parsed.setup) };
}
