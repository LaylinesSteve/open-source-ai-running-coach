/**
 * "Learn more" links for plan tips. The AI wrote its own article links, and
 * most of them were made up (404). Now each tip gets a link from this list by
 * its topic, or no link. Every URL here was opened and checked (December 2026).
 * Check them again from time to time: articles move.
 */
interface TipLink {
  topic: string;
  /** Tested on the tip title first, then on the title and description. */
  match: RegExp;
  url: string;
}

/** In order: the first topic that matches wins, so specific topics come first. */
export const TIP_LINKS: TipLink[] = [
  { topic: 'Back-to-back long runs', match: /back[- ]to[- ]back/i, url: 'https://runnersconnect.net/long-runs-training/' },
  { topic: 'Aid stations, drop bags and crew', match: /aid station|drop bag|\bcrew/i, url: 'https://www.irunfar.com/rethinking-the-aid-station' },
  { topic: 'Running at night', match: /\bnight|headlamp/i, url: 'https://www.irunfar.com/a-how-to-for-trail-running-at-night' },
  { topic: 'Blisters and chafing', match: /blister|chaf|foot care|\bfeet\b|toenail|\bsocks?\b/i, url: 'https://runnersconnect.net/chafing-blisters-stomach-runners/' },
  { topic: 'Hydration and electrolytes', match: /electrolyte|hydrat|sodium|\bsalt|\bfluids?\b/i, url: 'https://runnersconnect.net/electrolytes-sources-for-marathon/' },
  { topic: 'Fueling', match: /fuel|nutrition|\bgels?\b|calorie|\bcarb|\beat(ing)?\b|\bfood/i, url: 'https://www.irunfar.com/ultras-or-eating-competitions-eating-for-ultramarathons' },
  { topic: 'Power hiking', match: /power[- ]?hik|hiking|\bwalk(ing)?\b/i, url: 'https://www.irunfar.com/an-introduction-to-powerhiking' },
  { topic: 'Hills and downhills', match: /downhill|\bhills?\b|hilly|climb|descen|\bvert/i, url: 'https://www.irunfar.com/an-introduction-to-downhill-trail-running-techniques' },
  { topic: 'Taper', match: /taper|race week/i, url: 'https://runnersconnect.net/how-to-taper-for-a-marathon/' },
  { topic: 'Heat', match: /\bheat|\bhot\b|humid|summer/i, url: 'https://www.irunfar.com/the-basics-of-running-smart-in-hot-weather' },
  { topic: 'Cross-training', match: /cross[- ]?train|cycling|\bbik(e|ing)|swim|elliptical/i, url: 'https://www.irunfar.com/cross-training-for-runners' },
  { topic: 'Core', match: /\bcore\b|plank/i, url: 'https://strengthrunning.com/2012/01/the-standard-core-routine-video-demonstration/' },
  { topic: 'Strength', match: /strength|\bgym\b|weights|squat|lunge/i, url: 'https://strengthrunning.com/2015/07/best-strength-exercises-for-runners/' },
  { topic: 'Cadence and form', match: /cadence|\bform\b|stride|step rate|posture/i, url: 'https://strengthrunning.com/2020/02/best-running-cadence-step-rate/' },
  { topic: 'Easy pace', match: /\beasy|aerobic|conversational|zone ?2|long[- ]run pace|slow down/i, url: 'https://runnersconnect.net/aerobic-training-run-faster-by-running-easy/' },
  { topic: 'Speed work', match: /interval|tempo|speed|threshold|fartlek|\btrack\b/i, url: 'https://runnersconnect.net/tempo-intervals/' },
  { topic: 'Race pacing', match: /pacing|\bpace\b|negative split|race[- ]day/i, url: 'https://runnersconnect.net/marathon-pacing-training/' },
  { topic: 'Sleep and recovery', match: /sleep|recover|rest day|\brest\b/i, url: 'https://runnersconnect.net/how-to-sleep-better-for-runners/' },
  { topic: 'Injury prevention', match: /injur|niggle|\bpain|\bknee|achilles|\bshin|it band|plantar/i, url: 'https://runnersconnect.net/running-injury-prevention-guide/' },
  { topic: 'Mental game', match: /mental|mindset|\bmind\b|motivat|low point|confidence|\bdoubt/i, url: 'https://www.irunfar.com/mental-approaches-to-ultramarathons' },
  { topic: 'Trail running', match: /\btrails?\b|terrain|technical|single[- ]?track|\broots\b|\brocks\b/i, url: 'https://www.irunfar.com/tackling-new-terrain-basic-trail-running-techniques' },
];

const LISTED = new Set(TIP_LINKS.map((l) => l.url));

/** The checked link for a tip, or undefined when no topic matches. */
export function tipLink(tip: { title: string; description: string; url?: string }): string | undefined {
  if (tip.url && LISTED.has(tip.url)) return tip.url;
  const both = `${tip.title} ${tip.description}`;
  return (TIP_LINKS.find((l) => l.match.test(tip.title)) ?? TIP_LINKS.find((l) => l.match.test(both)))?.url;
}
