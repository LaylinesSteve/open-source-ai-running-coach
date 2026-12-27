/**
 * The ultra packing list: the data model, the stock lists, and the rules that fit a list to a race.
 * No server code here, so the page and the API routes can both use it.
 */

export const PACK_CATEGORIES = ['Gear', 'Health', 'Clothing', 'Tech', 'Food', 'Post race bag'] as const;

/** One row of the sheet. The amounts are text, because "box" and "bottle" are valid amounts. */
export interface PackItem {
  id: string;
  category: string;
  name: string;
  /** Total amount to pack. */
  count: string;
  /** Amount in the running vest at the start. */
  vest: string;
  /** Amount worn at the start. */
  wear: string;
  /** Amount in the drop bags. */
  dropBag: string;
  /** Amount that the crew carries. */
  crew: string;
  note?: string;
  /** The race rules require this item. */
  required?: boolean;
}

/** One aid station or other stop, from a race course file. */
export interface RaceStop {
  name: string;
  dist: number;
  dropBag?: number;
  crew?: string;
}

/** The facts of a race with a course map, cut down to what the packing list needs. */
export interface RaceFacts {
  slug: string;
  name: string;
  location: string;
  distance: number;
  climb: number;
  start: string;
  limitHours: number;
  lat: number;
  lon: number;
  stops: RaceStop[];
}

/** The race of the athlete's plan, sent to the packing tool when it opens from the Athlete OS. */
export interface PackingPreset {
  planId: string;
  raceName: string;
  /** YYYY-MM-DD, or ''. */
  date: string;
  distanceMi?: number;
  /** The 3D course of the plan: its aid stations, drop bags, climb and start time. */
  race?: RaceFacts;
}

/** What the runner told us about the race. All distances in miles, temperatures in °F. */
export interface RaceSetup {
  /** A race with a course map, or '' for another race. */
  raceSlug: string;
  raceName: string;
  location: string;
  distanceMi: number;
  climbFt: number;
  /** YYYY-MM-DD, or '' when not known. */
  date: string;
  /** HH:MM, 24-hour clock. */
  startTime: string;
  goalHours: number;
  longestGapMi: number;
  dropBagCount: number;
  highF: number | null;
  lowF: number | null;
  /** Chance of rain on race day, 0 to 100. */
  rainChance: number | null;
  /** The gear that the race rules require, one item per line. */
  requiredGear: string;
  /** Food and other personal preferences, in the runner's words. */
  preferences: string;
}

export const EMPTY_SETUP: RaceSetup = {
  raceSlug: '',
  raceName: '',
  location: '',
  distanceMi: 50,
  climbFt: 0,
  date: '',
  startTime: '06:00',
  goalHours: 12,
  longestGapMi: 6,
  dropBagCount: 1,
  highF: null,
  lowF: null,
  rainChance: null,
  requiredGear: '',
  preferences: '',
};

export function newItemId(): string {
  return Math.random().toString(36).slice(2, 9);
}

// ---------- Race analysis ----------

export interface StopAnalysis {
  aidCount: number;
  longestGapMi: number;
  longestGapFrom: string;
  longestGapTo: string;
  /** Drop bag stops after the start, in course order. One place can show more than once. */
  dropBagStops: RaceStop[];
  /** The number of different drop bag places. */
  dropBagCount: number;
}

export function analyzeStops(stops: RaceStop[]): StopAnalysis {
  const sorted = [...stops].sort((a, b) => a.dist - b.dist);
  let longestGapMi = 0;
  let longestGapFrom = '';
  let longestGapTo = '';
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i].dist - sorted[i - 1].dist;
    if (gap > longestGapMi) {
      longestGapMi = gap;
      longestGapFrom = sorted[i - 1].name;
      longestGapTo = sorted[i].name;
    }
  }
  const dropBagStops = sorted.filter((stop) => stop.dropBag && stop.dist > 0);
  // A bag that waits only at the finish is a post race bag, so the finish does not count.
  const places = new Set(dropBagStops.filter((stop) => stop !== sorted[sorted.length - 1]).map((stop) => stop.dropBag));
  return {
    aidCount: Math.max(0, sorted.length - 2),
    longestGapMi: Math.round(longestGapMi * 10) / 10,
    longestGapFrom,
    longestGapTo,
    dropBagStops,
    dropBagCount: places.size,
  };
}

/** The setup for a race with a course map. Keeps the runner's date, weather and preferences. */
export function setupFromRace(race: RaceFacts, previous: RaceSetup): RaceSetup {
  const analysis = analyzeStops(race.stops);
  // A first guess: most runners finish between half of the time limit and the limit.
  // A course with no limit keeps the goal that the runner has.
  // With no limit, the goal moves with the length of the race: 12 hours for 50 miles is 24 hours for 100 miles.
  const scaled = previous.distanceMi > 0 && race.distance > 0 ? Math.max(1, Math.round(((previous.goalHours || EMPTY_SETUP.goalHours) * race.distance) / previous.distanceMi)) : previous.goalHours || EMPTY_SETUP.goalHours;
  const goalHours = race.limitHours > 0 ? Math.round(race.limitHours * 0.8) : scaled;
  return {
    ...previous,
    raceSlug: race.slug,
    raceName: race.name,
    location: race.location,
    distanceMi: race.distance,
    climbFt: race.climb,
    startTime: race.start,
    goalHours,
    longestGapMi: analysis.longestGapMi,
    dropBagCount: analysis.dropBagCount,
  };
}

/** Hours of the race in the dark, with 8 PM to 6 AM as a rough night. */
export function darkHours(setup: RaceSetup): number {
  const [h, m] = setup.startTime.split(':').map(Number);
  const start = (Number.isFinite(h) ? h : 6) + (Number.isFinite(m) ? m : 0) / 60;
  const end = start + Math.max(0, setup.goalHours);
  let dark = 0;
  for (let day = -1; day * 24 < end; day++) {
    const nightStart = day * 24 + 20;
    const nightEnd = day * 24 + 30;
    dark += Math.max(0, Math.min(end, nightEnd) - Math.max(start, nightStart));
  }
  return Math.round(dark * 10) / 10;
}

/** Hours to cover the longest gap between aid stations, with 15% added for the slow parts. */
export function longestGapHours(setup: RaceSetup): number {
  if (!setup.distanceMi || !setup.goalHours) return 0;
  return (setup.longestGapMi * setup.goalHours * 1.15) / setup.distanceMi;
}

/** Liters of water to carry out of an aid station, in steps of half a liter. */
export function waterLiters(setup: RaceSetup): number {
  const high = setup.highF ?? 65;
  const perHour = high >= 85 ? 0.9 : high >= 75 ? 0.75 : 0.5;
  return Math.max(0.5, Math.ceil(longestGapHours(setup) * perHour * 2) / 2);
}

/** The lines of the required gear text, cleaned. */
export function requiredLines(text: string): string[] {
  return text
    .split(/[\n;]+/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter((line) => line.length > 1)
    .slice(0, 30);
}

export interface Insight {
  title: string;
  text: string;
}

/** What the race means for the pack, in plain words. */
export function raceInsights(setup: RaceSetup): Insight[] {
  const out: Insight[] = [];
  const gapHours = longestGapHours(setup);
  if (setup.longestGapMi > 0 && gapHours > 0) {
    const minutes = Math.round((gapHours * 60) / 5) * 5;
    const time = minutes >= 90 ? `${(minutes / 60).toFixed(1)} hours` : `${minutes} minutes`;
    out.push({
      title: 'Water',
      text: `The longest gap between aid stations is ${setup.longestGapMi} miles, about ${time} at your goal pace. Leave each aid station with ${waterLiters(setup)} L of water.`,
    });
    out.push({
      title: 'Food',
      text: `Plan about 250 calories each hour, ${Math.round((setup.goalHours * 250) / 100) * 100} in total. Carry ${Math.max(250, Math.round((gapHours * 250) / 50) * 50)} calories between aid stations, and put your favorites in the drop bags.`,
    });
  }
  const dark = darkHours(setup);
  if (dark >= 0.5) {
    out.push({
      title: 'Night',
      text: `About ${dark} hours of your race are in the dark. Carry a headlamp and spare batteries${dark >= 6 ? ', and put a second headlamp in a drop bag' : ''}.`,
    });
  } else {
    out.push({ title: 'Night', text: 'You finish in daylight at your goal pace. A small backup light is still a good idea.' });
  }
  if (setup.highF !== null && setup.lowF !== null) {
    const parts = [`Expect a high of ${setup.highF}°F and a low of ${setup.lowF}°F`];
    if (setup.rainChance !== null) parts[0] += `, with a ${setup.rainChance}% chance of rain`;
    const advice: string[] = [];
    if (setup.highF >= 80) advice.push('pack for heat: ice bandana, sunscreen, more electrolytes');
    if (setup.lowF <= 45) advice.push('pack for cold: gloves, a warm hat, a warm layer');
    if ((setup.rainChance ?? 0) >= 40) advice.push('carry a waterproof jacket');
    if (setup.highF - setup.lowF >= 25) advice.push('plan a clothing change for the night');
    out.push({ title: 'Weather', text: `${parts[0]}.${advice.length ? ` ${capitalize(advice.join('; '))}.` : ''}` });
  } else {
    out.push({ title: 'Weather', text: 'Add your race date and get the expected weather, or type the temperatures in.' });
  }
  out.push({
    title: 'Drop bags',
    text:
      setup.dropBagCount > 0
        ? `You can use ${setup.dropBagCount} drop bag${setup.dropBagCount === 1 ? '' : 's'}. Put spare shoes, socks, food and night gear there, not in your vest.`
        : 'This race has no drop bags, so the vest carries everything that you do not get from aid stations.',
  });
  const required = requiredLines(setup.requiredGear);
  if (required.length) {
    out.push({ title: 'Race rules', text: `The race requires ${required.length} item${required.length === 1 ? '' : 's'}. The list marks them as required.` });
  }
  return out;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------- Stock lists ----------

/** category, item, count, vest, wear, drop bag */
type Row = [string, string, string, string, string, string];

const POST_RACE: Row[] = [
  ['Post race bag', 'Sandals or slip-on shoes', '1', '', '', ''],
  ['Post race bag', 'Pants', '1', '', '', ''],
  ['Post race bag', 'Shorts', '1', '', '', ''],
  ['Post race bag', 'Underwear', '1', '', '', ''],
  ['Post race bag', 'Short sleeve shirt', '1', '', '', ''],
  ['Post race bag', 'Long sleeve shirt', '1', '', '', ''],
  ['Post race bag', 'Socks', '1', '', '', ''],
  ['Post race bag', 'Wool hat', '1', '', '', ''],
  ['Post race bag', 'Puffy coat', '1', '', '', ''],
  ['Post race bag', 'Favorite drink', '1', '', '', ''],
];

const ROWS_50K: Row[] = [
  ['Gear', 'Running vest', '1', '', '1', ''],
  ['Gear', 'Soft flasks (0.5 L)', '2', '2', '', ''],
  ['Gear', 'Collapsible cup', '1', '1', '', ''],
  ['Health', 'Lube stick', '1', '1', '', ''],
  ['Health', 'Small first aid kit', '1', '1', '', ''],
  ['Health', 'Toilet kit', '1', '1', '', ''],
  ['Health', 'Sunscreen', '1', '', '', ''],
  ['Clothing', 'Wind jacket', '1', '1', '', ''],
  ['Clothing', 'Hat', '1', '', '1', ''],
  ['Clothing', 'Sunglasses', '1', '', '1', ''],
  ['Clothing', 'Running shoes', '1', '', '1', ''],
  ['Clothing', 'Socks', '1', '', '1', ''],
  ['Clothing', 'Short sleeve shirt', '1', '', '1', ''],
  ['Clothing', 'Shorts', '1', '', '1', ''],
  ['Tech', 'Watch', '1', '', '1', ''],
  ['Tech', 'Phone', '1', '1', '', ''],
  ['Food', 'Gels or chews', '6', '6', '', ''],
  ['Food', 'Waffles or bars', '3', '3', '', ''],
  ['Food', 'Electrolyte mix (servings)', '4', '4', '', ''],
  ['Post race bag', 'Sandals or slip-on shoes', '1', '', '', ''],
  ['Post race bag', 'Dry shirt', '1', '', '', ''],
  ['Post race bag', 'Warm layer', '1', '', '', ''],
  ['Post race bag', 'Favorite drink', '1', '', '', ''],
];

const ROWS_50M: Row[] = [
  ['Gear', 'Running vest', '1', '', '1', ''],
  ['Gear', 'Bladder (1 to 1.5 L)', '1', '1', '', ''],
  ['Gear', 'Soft flasks (0.5 L)', '2', '2', '', ''],
  ['Gear', 'Collapsible cup', '1', '1', '', ''],
  ['Gear', 'Headlamp', '1', '', '', '1'],
  ['Gear', 'Spare batteries', '2', '', '', '2'],
  ['Health', 'Lube stick', '1', '1', '', ''],
  ['Health', 'First aid kit', '1', '1', '', ''],
  ['Health', 'Toilet kit', '1', '1', '', ''],
  ['Health', 'Pill container', '1', '1', '', ''],
  ['Health', 'Sunscreen', '1', '', '', '1'],
  ['Health', 'Extra zip bags', '3', '1', '', '2'],
  ['Clothing', 'Wind or rain jacket', '1', '1', '', ''],
  ['Clothing', 'Bandana', '2', '', '1', '1'],
  ['Clothing', 'Sunglasses', '1', '', '1', ''],
  ['Clothing', 'Hat', '2', '', '1', '1'],
  ['Clothing', 'Running shoes', '2', '', '1', '1'],
  ['Clothing', 'Socks', '2', '', '1', '1'],
  ['Clothing', 'Long sleeve shirt', '1', '', '', '1'],
  ['Clothing', 'Short sleeve shirt', '2', '', '1', '1'],
  ['Clothing', 'Shorts', '1', '', '1', ''],
  ['Tech', 'Watch', '1', '', '1', ''],
  ['Tech', 'Phone', '1', '1', '', ''],
  ['Tech', 'Battery and cords', '1', '', '', '1'],
  ['Food', 'Gels or chews', '12', '4', '', '8'],
  ['Food', 'Waffles', '5', '2', '', '3'],
  ['Food', 'Fig bars', '4', '1', '', '3'],
  ['Food', 'Salty snack', '3', '1', '', '2'],
  ['Food', 'Fuel mix (servings)', '6', '2', '', '4'],
  ['Food', 'Electrolytes (servings)', '8', '2', '', '6'],
  ...POST_RACE,
];

/** A real list that one runner used for a 100 mile race with drop bags. */
const ROWS_100M: Row[] = [
  ['Gear', 'Running vest', '1', '', '1', ''],
  ['Gear', 'Bladder (1 to 2 L)', '1', '1', '', ''],
  ['Gear', 'Soft flasks (0.5 L)', '2', '2', '', ''],
  ['Gear', 'Filter cap', '1', '1', '', ''],
  ['Gear', 'Collapsible cup', '1', '1', '', ''],
  ['Gear', 'Pole quiver', '1', '1', '', ''],
  ['Gear', 'Poles', '2', '2', '', ''],
  ['Gear', 'Headlamp', '2', '', '1', '1'],
  ['Gear', 'AAA batteries', '3', '1', '', '2'],
  ['Gear', 'Knife', '1', '1', '', ''],
  ['Gear', 'Paracord', '1', '1', '', ''],
  ['Gear', 'Carabiner', '1', '1', '', ''],
  ['Health', 'Ankle brace', '2', '1', '', '1'],
  ['Health', 'Extra zip bags', '6', '1', '', '5'],
  ['Health', 'Lube stick', '1', '1', '', ''],
  ['Health', 'First aid kit', '1', '1', '', ''],
  ['Health', 'Toilet kit', '1', '1', '', ''],
  ['Health', 'Pill container', '1', '1', '', ''],
  ['Health', 'Sunscreen', '1', '', '', '1'],
  ['Health', 'Muscle lotion', '1', '', '', '1'],
  ['Health', 'Caffeine mints or tablets', '1', '1', '', ''],
  ['Health', 'Bug spray wipes', 'box', '1', '', 'box'],
  ['Clothing', 'Wind or rain jacket', '2', '1', '', '1'],
  ['Clothing', 'Soft shell jacket', '1', '', '', '1'],
  ['Clothing', 'Bandana', '4', '', '1', '3'],
  ['Clothing', 'Sunglasses', '2', '1', '', '1'],
  ['Clothing', 'Hat', '3', '', '1', '2'],
  ['Clothing', 'Running shoes', '3', '', '1', '2'],
  ['Clothing', 'Socks', '4', '', '1', '3'],
  ['Clothing', 'Long sleeve shirt', '2', '1', '', '1'],
  ['Clothing', 'Short sleeve shirt', '4', '', '1', '3'],
  ['Clothing', 'Compression sleeves', '2', '', '1', '1'],
  ['Clothing', 'Shorts', '3', '', '1', '2'],
  ['Clothing', 'Underwear', '3', '', '1', '2'],
  ['Clothing', 'Towel', '1', '', '', '1'],
  ['Tech', 'Watch', '1', '', '1', ''],
  ['Tech', 'Battery and phone cord', '1', '1', '', ''],
  ['Tech', 'Watch cord', '1', '1', '', ''],
  ['Food', 'Gummy candy', 'box', '1', '', 'box'],
  ['Food', 'Waffles', '8', '1', '', '7'],
  ['Food', 'Tortillas', 'package', '2', '', 'package'],
  ['Food', 'Fig bars', 'box', '2', '', 'box'],
  ['Food', 'Cheese crackers', '5', '1', '', '4'],
  ['Food', 'Fuel mix', 'box', '1', '', 'box'],
  ['Food', 'Electrolytes', 'box', '2', '', 'box'],
  ['Food', 'Matcha or coffee sticks', 'pack', '1', '', 'box'],
  ['Food', 'Beef sticks', 'box', '', '', 'box'],
  ...POST_RACE,
];

const ROWS_MOUNTAIN: Row[] = [
  ['Gear', 'Running vest (10 to 12 L)', '1', '', '1', ''],
  ['Gear', 'Bladder (1.5 to 2 L)', '1', '1', '', ''],
  ['Gear', 'Soft flasks (0.5 L)', '2', '2', '', ''],
  ['Gear', 'Filter cap', '1', '1', '', ''],
  ['Gear', 'Collapsible cup', '1', '1', '', ''],
  ['Gear', 'Poles', '2', '2', '', ''],
  ['Gear', 'Headlamp', '2', '1', '', '1'],
  ['Gear', 'Spare batteries', '4', '2', '', '2'],
  ['Gear', 'Emergency blanket', '1', '1', '', ''],
  ['Gear', 'Whistle', '1', '1', '', ''],
  ['Gear', 'Course map or GPX on watch', '1', '1', '', ''],
  ['Health', 'First aid kit with blister care', '1', '1', '', ''],
  ['Health', 'Lube stick', '1', '1', '', ''],
  ['Health', 'Toilet kit', '1', '1', '', ''],
  ['Health', 'Pill container', '1', '1', '', ''],
  ['Health', 'Sunscreen', '2', '1', '', '1'],
  ['Health', 'Lip balm', '1', '1', '', ''],
  ['Health', 'Extra zip bags', '6', '1', '', '5'],
  ['Clothing', 'Waterproof jacket with hood', '1', '1', '', ''],
  ['Clothing', 'Waterproof pants', '1', '1', '', ''],
  ['Clothing', 'Warm mid layer', '2', '1', '', '1'],
  ['Clothing', 'Gloves', '2', '1', '', '1'],
  ['Clothing', 'Warm hat or buff', '2', '1', '', '1'],
  ['Clothing', 'Sun hat', '2', '', '1', '1'],
  ['Clothing', 'Sunglasses', '1', '', '1', ''],
  ['Clothing', 'Running shoes', '3', '', '1', '2'],
  ['Clothing', 'Socks', '4', '', '1', '3'],
  ['Clothing', 'Long sleeve shirt', '2', '', '', '2'],
  ['Clothing', 'Short sleeve shirt', '3', '', '1', '2'],
  ['Clothing', 'Tights', '1', '', '', '1'],
  ['Clothing', 'Shorts', '2', '', '1', '1'],
  ['Tech', 'Watch', '1', '', '1', ''],
  ['Tech', 'Phone', '1', '1', '', ''],
  ['Tech', 'Battery and cords', '1', '1', '', ''],
  ['Food', 'Gels or chews', '24', '6', '', '18'],
  ['Food', 'Waffles or bars', '10', '3', '', '7'],
  ['Food', 'Real food (wraps, potatoes)', '6', '1', '', '5'],
  ['Food', 'Salty snack', '6', '1', '', '5'],
  ['Food', 'Fuel mix (servings)', '16', '4', '', '12'],
  ['Food', 'Electrolytes (servings)', '20', '4', '', '16'],
  ['Food', 'Coffee or caffeine', '4', '1', '', '3'],
  ...POST_RACE,
];

export interface StockList {
  key: string;
  name: string;
  detail: string;
  rows: Row[];
}

export const STOCK_LISTS: StockList[] = [
  { key: '50k', name: '50K', detail: 'A light vest, aid every few miles, no drop bags.', rows: ROWS_50K },
  { key: '50m', name: '50 mile', detail: 'One drop bag, and a headlamp for a late finish.', rows: ROWS_50M },
  { key: '100m', name: '100 mile', detail: 'A real list from a 100 mile race with drop bags.', rows: ROWS_100M },
  { key: 'mountain', name: 'Mountain 100', detail: 'Cold nights, long gaps and a required kit.', rows: ROWS_MOUNTAIN },
];

/** The stock list that fits a distance best. */
export function suggestedStockKey(setup: RaceSetup): string {
  if (setup.distanceMi <= 40) return '50k';
  if (setup.distanceMi <= 75) return '50m';
  const mountain = setup.climbFt >= 15000 || (setup.lowF !== null && setup.lowF <= 35);
  return mountain ? 'mountain' : '100m';
}

// ---------- Fit a list to a race ----------

const STOP_WORDS = new Set(['the', 'and', 'with', 'for', 'one', 'two', 'min', 'minimum', 'least', 'capacity', 'working', 'spare', 'extra', 'full']);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/s$/, ''))
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

function find(items: PackItem[], pattern: RegExp): PackItem | undefined {
  return items.find((item) => pattern.test(item.name));
}

function addNote(item: PackItem, note: string): void {
  if (!item.note?.includes(note)) item.note = item.note ? `${item.note} ${note}` : note;
}

/** A stock list, changed to fit the race: water, night, weather, drop bags and the race rules. */
export function buildList(stockKey: string, setup: RaceSetup): PackItem[] {
  const stock = STOCK_LISTS.find((list) => list.key === stockKey) ?? STOCK_LISTS[0];
  const items: PackItem[] = stock.rows.map(([category, name, count, vest, wear, dropBag]) => ({
    id: newItemId(),
    category,
    name,
    count,
    vest,
    wear,
    dropBag,
    crew: '',
  }));
  const add = (category: string, name: string, count: string, vest: string, wear: string, dropBag: string, note: string) => {
    const index = items.map((item) => item.category).lastIndexOf(category);
    const item: PackItem = { id: newItemId(), category, name, count, vest, wear, dropBag, crew: '', note };
    items.splice(index < 0 ? items.length : index + 1, 0, item);
    return item;
  };

  // Water for the longest gap between aid stations.
  const liters = waterLiters(setup);
  const waterNote = `Carry ${liters} L for the ${setup.longestGapMi} mile gap.`;
  const bladder = find(items, /bladder/i);
  const flasks = find(items, /flask/i);
  if (liters > 1 && !bladder) {
    add('Gear', `Bladder (${liters > 2 ? 2 : 1.5} L)`, '1', '1', '', '', waterNote);
  } else if (liters <= 1 && bladder && setup.longestGapMi > 0) {
    addNote(bladder, 'Optional: two flasks are enough for the gaps on this course.');
  } else if (bladder) {
    addNote(bladder, waterNote);
  }
  if (flasks && (liters <= 1 || !bladder)) addNote(flasks, waterNote);

  // Light for the hours in the dark.
  const dark = darkHours(setup);
  const lamp = find(items, /headlamp/i);
  if (dark >= 0.5) {
    const nightNote = `About ${dark} hours in the dark.`;
    if (lamp) {
      addNote(lamp, nightNote);
    } else {
      add('Gear', 'Headlamp', '1', '1', '', '', nightNote);
      add('Gear', 'Spare batteries', '2', '2', '', '', 'For the headlamp.');
    }
  } else if (lamp) {
    addNote(lamp, 'You finish in daylight at your goal pace. Keep one as a backup.');
  }

  // Weather.
  if (setup.lowF !== null && setup.lowF <= 45) {
    const cold = `Low of ${setup.lowF}°F.`;
    if (!find(items, /glove/i)) add('Clothing', 'Gloves', '1', '1', '', '', cold);
    if (!find(items, /warm hat|wool hat|beanie|buff/i) || find(items, /warm hat|wool hat|beanie|buff/i)?.category === 'Post race bag') {
      add('Clothing', 'Warm hat or buff', '1', '1', '', '', cold);
    }
    if (!find(items, /mid layer|soft shell|fleece|puffy jacket/i)) add('Clothing', 'Warm layer', '1', '1', '', '', cold);
  }
  if (setup.rainChance !== null && setup.rainChance >= 40) {
    const jacket = find(items, /waterproof|rain/i);
    const rain = `${setup.rainChance}% chance of rain.`;
    if (jacket) addNote(jacket, `${rain} Take a waterproof one.`);
    else add('Clothing', 'Waterproof jacket', '1', '1', '', '', rain);
  }
  if (setup.highF !== null && setup.highF >= 80) {
    const heat = `High of ${setup.highF}°F.`;
    const bandana = find(items, /bandana/i);
    if (bandana) addNote(bandana, `${heat} Fill it with ice at aid stations.`);
    else add('Clothing', 'Ice bandana', '1', '', '1', '', heat);
    const sunscreen = find(items, /sunscreen/i);
    if (sunscreen) addNote(sunscreen, heat);
    const electrolytes = find(items, /electrolyte/i);
    if (electrolytes) addNote(electrolytes, `${heat} Take more than usual.`);
  }

  // Without drop bags, nothing can wait on the course.
  if (setup.dropBagCount === 0) {
    for (const item of items) {
      if (!item.dropBag) continue;
      item.dropBag = '';
      addNote(item, 'No drop bags at this race: carry it, move it to the crew column, or leave it out.');
    }
  }

  // The gear that the race rules require.
  for (const line of requiredLines(setup.requiredGear)) {
    const wanted = words(line);
    const match = items.find(
      (item) => item.category !== 'Post race bag' && wanted.some((word) => words(item.name).includes(word))
    );
    if (match) {
      match.required = true;
      addNote(match, `Race rule: ${line}.`);
    } else {
      add('Gear', capitalize(line), '1', '1', '', '', 'Required by the race.').required = true;
    }
  }
  return items;
}

// ---------- Changes from the chat ----------

export interface PackOp {
  op: 'add' | 'update' | 'remove';
  id?: string;
  category?: string;
  name?: string;
  count?: string;
  vest?: string;
  wear?: string;
  dropBag?: string;
  crew?: string;
  note?: string;
  required?: boolean;
}

export const MAX_ITEMS = 150;
const MAX_FIELD_CHARS = 120;

function clean(value: unknown, max = MAX_FIELD_CHARS): string | undefined {
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return undefined;
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Keep only the valid parts of the changes that the AI sent. */
export function sanitizeOps(raw: unknown): PackOp[] {
  if (!Array.isArray(raw)) return [];
  const ops: PackOp[] = [];
  for (const entry of raw.slice(0, 80)) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (e.op !== 'add' && e.op !== 'update' && e.op !== 'remove') continue;
    const op: PackOp = { op: e.op };
    for (const key of ['id', 'category', 'name', 'count', 'vest', 'wear', 'dropBag', 'crew'] as const) {
      const value = clean(e[key]);
      if (value !== undefined) op[key] = value;
    }
    const note = clean(e.note, 240);
    if (note !== undefined) op.note = note;
    if (typeof e.required === 'boolean') op.required = e.required;
    if (op.op === 'add' ? !op.name : !op.id) continue;
    ops.push(op);
  }
  return ops;
}

/** Make the changes on the list. Returns the new list and one line for each change made. */
export function applyOps(items: PackItem[], ops: PackOp[]): { items: PackItem[]; changes: string[] } {
  const next = items.map((item) => ({ ...item }));
  const changes: string[] = [];
  for (const op of ops) {
    if (op.op === 'add') {
      if (next.length >= MAX_ITEMS || !op.name) continue;
      const category =
        PACK_CATEGORIES.find((c) => c.toLowerCase() === (op.category ?? '').toLowerCase()) ?? 'Gear';
      const item: PackItem = {
        id: newItemId(),
        category,
        name: op.name,
        count: op.count ?? '1',
        vest: op.vest ?? '',
        wear: op.wear ?? '',
        dropBag: op.dropBag ?? '',
        crew: op.crew ?? '',
        ...(op.note ? { note: op.note } : {}),
        ...(op.required ? { required: true } : {}),
      };
      const index = next.map((i) => i.category).lastIndexOf(category);
      next.splice(index < 0 ? next.length : index + 1, 0, item);
      changes.push(`Added ${item.name}`);
      continue;
    }
    const index = next.findIndex((item) => item.id === op.id);
    if (index < 0) continue;
    if (op.op === 'remove') {
      changes.push(`Removed ${next[index].name}`);
      next.splice(index, 1);
      continue;
    }
    const item = next[index];
    const before = JSON.stringify(item);
    const category = PACK_CATEGORIES.find((c) => c.toLowerCase() === (op.category ?? '').toLowerCase());
    if (category) item.category = category;
    if (op.name) item.name = op.name;
    for (const key of ['count', 'vest', 'wear', 'dropBag', 'crew', 'note'] as const) {
      if (op[key] !== undefined) item[key] = op[key];
    }
    if (op.required !== undefined) item.required = op.required;
    if (JSON.stringify(item) !== before) changes.push(`Changed ${item.name}`);
  }
  return { items: next, changes };
}

// ---------- The sheet as rows ----------

export const SHEET_HEADER = ['', 'Count', 'Item', 'Vest', 'Wear', 'Drop bag', 'Crew', 'Note'];

/** The list as the rows of a spreadsheet, in the layout of the on-screen sheet. */
export function sheetRows(items: PackItem[]): string[][] {
  const rows: string[][] = [SHEET_HEADER];
  const categories = [
    ...PACK_CATEGORIES,
    ...new Set(items.map((item) => item.category).filter((c) => !(PACK_CATEGORIES as readonly string[]).includes(c))),
  ];
  for (const category of categories) {
    const group = items.filter((item) => item.category === category);
    if (!group.length) continue;
    group.forEach((item, index) => {
      const note = [item.required ? 'REQUIRED' : '', item.note ?? ''].filter(Boolean).join(' · ');
      rows.push([index === 0 ? category.toUpperCase() : '', item.count, item.name, item.vest, item.wear, item.dropBag, item.crew ?? '', note]);
    });
    rows.push([]);
  }
  return rows;
}

// ---------- Race fields from the chat ----------

const SETUP_TEXT: Partial<Record<keyof RaceSetup, number>> = { raceSlug: 40, raceName: 120, location: 120, requiredGear: 2000, preferences: 2000 };
const SETUP_NUMBER: Partial<Record<keyof RaceSetup, [number, number]>> = {
  distanceMi: [1, 500],
  climbFt: [0, 100000],
  goalHours: [1, 200],
  longestGapMi: [0, 100],
  dropBagCount: [0, 20],
  highF: [-60, 140],
  lowF: [-60, 140],
  rainChance: [0, 100],
};

/** Keep only the valid race fields that the AI sent. A field that is not there does not change. */
export function sanitizeSetupPatch(raw: unknown): Partial<RaceSetup> {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const [key, max] of Object.entries(SETUP_TEXT)) {
    // An empty text means that the AI has nothing for the field, not that the field must be cleared.
    if (typeof r[key] === 'string' && r[key].trim()) patch[key] = r[key].trim().slice(0, max);
  }
  for (const [key, [min, max]] of Object.entries(SETUP_NUMBER)) {
    const n = Number(r[key]);
    if (r[key] !== null && r[key] !== undefined && r[key] !== '' && Number.isFinite(n)) {
      patch[key] = Math.min(max, Math.max(min, key === 'dropBagCount' ? Math.round(n) : n));
    }
  }
  if (typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) patch.date = r.date;
  if (typeof r.startTime === 'string' && /^\d{1,2}:\d{2}$/.test(r.startTime)) patch.startTime = r.startTime.padStart(5, '0');
  return patch as Partial<RaceSetup>;
}

const SETUP_LABELS: Record<keyof RaceSetup, string> = {
  raceSlug: 'race',
  raceName: 'race name',
  location: 'town',
  distanceMi: 'distance',
  climbFt: 'climb',
  date: 'race date',
  startTime: 'start time',
  goalHours: 'goal time',
  longestGapMi: 'longest gap',
  dropBagCount: 'drop bags',
  highF: 'high',
  lowF: 'low',
  rainChance: 'chance of rain',
  requiredGear: 'required gear',
  preferences: 'preferences',
};

/**
 * Put the race fields from the chat on the setup. For a race with a course map, the map gives
 * the course facts, so the AI's guesses for them are dropped.
 */
export function applySetupPatch(
  setup: RaceSetup,
  patch: Partial<RaceSetup>,
  races: RaceFacts[]
): { setup: RaceSetup; filled: string[] } {
  let next = { ...setup };
  const rest: Partial<RaceSetup> = { ...patch };
  const race = patch.raceSlug ? races.find((r) => r.slug === patch.raceSlug) : undefined;
  delete rest.raceSlug;
  if (race) {
    const goalHours = rest.goalHours;
    if (race.slug !== setup.raceSlug) {
      next = { ...setupFromRace(race, next), highF: null, lowF: null, rainChance: null };
    }
    for (const key of ['raceName', 'location', 'distanceMi', 'climbFt', 'startTime', 'longestGapMi', 'dropBagCount'] as const) {
      delete rest[key];
    }
    if (goalHours !== undefined) rest.goalHours = goalHours;
  } else if (/^u-[a-f0-9]{10}$/.test(setup.raceSlug) && races.some((r) => r.slug === setup.raceSlug)) {
    // The race is one that a runner added to the race list. The AI does not know it, so it cannot name it:
    // the race and the facts of its course stay, and the other fields of the answer apply.
    for (const key of ['raceName', 'location', 'distanceMi', 'climbFt', 'startTime', 'longestGapMi', 'dropBagCount'] as const) {
      delete rest[key];
    }
  } else if (rest.raceName && rest.raceName !== setup.raceName) {
    // The runner named a race without a course map.
    next.raceSlug = '';
  }
  next = { ...next, ...rest };
  const filled = (Object.keys(SETUP_LABELS) as (keyof RaceSetup)[])
    .filter((key) => key !== 'raceName' && next[key] !== setup[key])
    .map((key) => SETUP_LABELS[key]);
  return { setup: next, filled };
}
