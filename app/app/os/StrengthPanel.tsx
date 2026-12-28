import type { CSSProperties } from 'react';
import type { TrainingEntry, WeekLoad } from '@/lib/os-types';
import { T, buttonPrimary, card, cardTitle } from './theme';

const muted: CSSProperties = { margin: 0, color: T.muted, fontSize: 14 };
const linkButton: CSSProperties = { ...buttonPrimary, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** The newest sessions that the tab lists. The Log tab has all of them. */
const SHOWN = 5;

/** "Tue, Mar 3", with the year when it is not the year of today. */
function dayText(ymd: string, today: string): string {
  const date = new Date(`${ymd}T00:00:00Z`);
  const month = MONTHS[date.getUTCMonth()];
  if (!month) return ymd;
  const year = ymd.slice(0, 4) !== today.slice(0, 4) ? `, ${ymd.slice(0, 4)}` : '';
  return `${DAYS[date.getUTCDay()]}, ${month} ${date.getUTCDate()}${year}`;
}

/** "45 min" or "1 h 5 min". '' with no time. */
function timeText(sec: number | undefined): string {
  if (!sec || sec < 60) return '';
  const min = Math.round(sec / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** The numbers of one session in short: the time, the weight lifted and the count of exercises. */
function detailText(entry: TrainingEntry): string {
  const parts: string[] = [];
  const time = timeText(entry.durationSec);
  if (time) parts.push(time);
  const lb = entry.strength?.volumeLb ?? 0;
  if (lb > 0) parts.push(`${Math.round(lb).toLocaleString('en-US')} lb lifted`);
  const rows = entry.strength?.rows.length ?? 0;
  if (rows > 0) parts.push(`${rows} ${rows === 1 ? 'exercise' : 'exercises'}`);
  return parts.join(' · ');
}

/**
 * The Strength tab: the strength sessions of the athlete in short, and the way into the session tracker.
 * The tracker has its own page: the workouts, the sets with reps and weight, the rest timers and the workout builder.
 * With a plan, the tracker of that plan opens, and its sessions go into the log of this page.
 * `ownId`: the strength record of the owner with no plan. Its sessions are in the log too, so it has a link.
 */
export default function StrengthPanel({ entries, week, planId, ownId, today }: { entries: TrainingEntry[]; week: WeekLoad | undefined; planId: string | undefined; ownId?: string; today: string }) {
  const sessions = entries.filter((e) => e.kind === 'strength').sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const shown = sessions.slice(0, SHOWN);
  const done = week?.strengthSessions ?? 0;
  const ownHref = ownId && /^[a-f0-9]{12}$/.test(ownId) ? `/app/strength/${ownId}` : '';
  const href = planId ? `/app/plan/${encodeURIComponent(planId)}/strength` : ownHref || '/app/strength/new';
  /** The tracker behind the button saves into the log of this page. */
  const linked = !!planId || !!ownHref;
  /** With a plan, the workouts of the owner without a plan have a second link. */
  const ownLink = planId && ownHref ? (
    <a href={ownHref} style={{ alignSelf: 'flex-start', minHeight: T.tap, display: 'inline-flex', alignItems: 'center', color: T.text, fontSize: 14, fontWeight: 600 }}>
      Open my workouts without a plan
    </a>
  ) : null;

  if (!shown.length) {
    return (
      <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={cardTitle}>STRENGTH</h2>
        <p style={{ margin: 0, fontSize: 19, lineHeight: 1.3, fontWeight: 700 }}>Strong legs hold your form late in a run.</p>
        <p style={muted}>The session tracker is made for use in the middle of a workout.</p>
        <ul style={{ margin: 0, paddingLeft: 18, color: T.text, fontSize: 15, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>Tap each set off, and log your reps and weight</li>
          <li>Rest timers between the sets</li>
          <li>Build your own workout, or let the AI coach build it</li>
        </ul>
        <a href={href} className="os-btn" style={linkButton}>
          {linked ? 'Start a strength session' : 'Build a strength workout'}
        </a>
        {ownLink}
        <p style={{ ...muted, fontSize: 13 }}>{linked ? 'Each session you save shows here and in your log.' : 'With a training plan, each session you save also shows here and in your log.'}</p>
      </section>
    );
  }

  return (
    <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>STRENGTH</h2>
        <p style={{ margin: 0, fontFamily: T.display, fontSize: 30, lineHeight: 1, color: T.text, fontVariantNumeric: T.nums }}>
          {done}
          <span style={{ fontSize: 18, color: T.faint }}> {done === 1 ? 'session' : 'sessions'} this week</span>
        </p>
      </div>
      <a href={href} className="os-btn" style={linkButton}>
        {linked ? 'Open strength sessions' : 'Build a strength workout'}
      </a>
      {ownLink}
      <div>
        <h3 style={{ margin: '0 0 2px', fontSize: 13, fontWeight: 700, letterSpacing: '0.06em', color: T.muted }}>NEWEST SESSIONS</h3>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
          {shown.map((entry) => {
            const detail = detailText(entry);
            return (
              <li key={entry.id} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 0', borderTop: `1px solid ${T.line}` }}>
                <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                  <span style={{ minWidth: 0, fontSize: 15, fontWeight: 600, color: T.text, overflowWrap: 'anywhere' }}>{entry.title}</span>
                  <span style={{ flex: 'none', fontSize: 13, color: T.muted, whiteSpace: 'nowrap' }}>{dayText(entry.date, today)}</span>
                </span>
                {detail && <span style={{ fontSize: 13, color: T.muted, fontVariantNumeric: T.nums }}>{detail}</span>}
              </li>
            );
          })}
        </ul>
      </div>
      {sessions.length > SHOWN && <p style={{ ...muted, fontSize: 13 }}>The Log tab has your older sessions.</p>}
    </section>
  );
}
