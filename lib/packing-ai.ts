import { geminiGenerate } from '@/lib/gemini';
import {
  PACK_CATEGORIES,
  darkHours,
  raceInsights,
  sanitizeOps,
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
  message: string
): Promise<{ reply: string; ops: PackOp[] }> {
  const systemInstruction = `You are an experienced ultramarathon runner who helps one runner build the packing list for their race. The runner sees the list as a spreadsheet next to this chat. You change the list with "ops", and the app shows the result at once.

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
- If the list is empty and you know the distance, build a complete list with add ops.
- Send an empty ops array when nothing changes.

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
    generationConfig: { temperature: 0.5, responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA },
  });
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty response from Gemini');
  const parsed = JSON.parse(text) as { reply?: unknown; ops?: unknown };
  const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
  if (!reply) throw new Error('No reply in the Gemini response');
  return { reply, ops: sanitizeOps(parsed.ops) };
}
