/**
 * A sample of the Athlete OS Today page for the homepage. All values are made up.
 * It shows the main parts of the real page: the notes, the miles of the week and the fitness numbers.
 */
import { T, card, cardTitle, eyebrow } from '@/app/app/os/theme';

const NOTES = [
  { label: 'Run', text: '7 easy miles on trail. Walk the steep climbs.' },
  { label: 'Fuel', text: 'Eat something every 30 minutes, even when you feel fine.' },
  { label: 'Watch for', text: 'Going out too fast. You should be able to chat the whole way.' },
];
const WEEK = [
  { day: 'M', miles: 0 },
  { day: 'T', miles: 4 },
  { day: 'W', miles: 5 },
  { day: 'T', miles: 4 },
  { day: 'F', miles: 0 },
  { day: 'S', miles: 0, today: true },
  { day: 'S', miles: 0 },
];
const GOAL = 24;
const DONE = WEEK.reduce((sum, d) => sum + d.miles, 0);
const FITNESS = [
  { label: 'Fitness', value: '34' },
  { label: 'Fatigue', value: '41' },
  { label: 'Form', value: '-7' },
];

export default function AthleteOsPreview() {
  return (
    <figure style={{ margin: 0, width: '100%', maxWidth: 400 }}>
      <div
        role="img"
        aria-label={`Sample Athlete OS day: a 7 mile easy trail run with fueling advice, ${DONE} of ${GOAL} miles done this week, and fitness, fatigue and form numbers.`}
        style={{
          background: T.bg,
          color: T.text,
          fontFamily: T.body,
          fontSize: 14,
          lineHeight: 1.45,
          borderRadius: 28,
          border: '6px solid var(--c-line)',
          overflow: 'hidden',
          textAlign: 'left',
          boxShadow: '0 30px 80px rgba(232, 93, 4, 0.18)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 18px', borderBottom: `1px solid ${T.line}` }}>
          <span style={{ fontFamily: T.display, fontSize: 20, lineHeight: 1, letterSpacing: '0.08em', color: T.orangeText }}>ATHLETE OS</span>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </div>
        <div style={{ padding: '16px 18px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <span style={{ fontFamily: T.display, fontSize: 40, lineHeight: 1, letterSpacing: '0.02em' }}>Today</span>
            <span style={{ color: T.muted, fontSize: 13 }}>Saturday</span>
          </div>

          <div style={{ ...card, padding: 16, background: T.orangeTint, borderColor: 'transparent' }}>
            <p style={cardTitle}>Long run day. Keep it slow.</p>
            <div style={{ display: 'grid', gap: 9, marginTop: 12 }}>
              {NOTES.map((n) => (
                <div key={n.label}>
                  <span style={{ ...eyebrow, color: T.orangeText, display: 'block' }}>{n.label}</span>
                  {n.text}
                </div>
              ))}
            </div>
          </div>

          <div style={{ ...card, padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span style={cardTitle}>This week</span>
              <span style={{ fontVariantNumeric: T.nums }}>
                <strong>{DONE}</strong> of {GOAL} miles
              </span>
            </div>
            <div style={{ height: 8, borderRadius: 4, background: T.subtle, margin: '10px 0 12px', overflow: 'hidden' }}>
              <div style={{ width: `${(DONE / GOAL) * 100}%`, height: '100%', background: T.orange }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', textAlign: 'center' }}>
              {WEEK.map((d, i) => (
                <div key={i} style={{ padding: '4px 0', borderRadius: 8, background: d.today ? T.orangeTint : undefined }}>
                  <span style={{ display: 'block', fontSize: 12, color: T.muted }}>{d.day}</span>
                  <strong style={{ fontVariantNumeric: T.nums }}>{d.miles || '–'}</strong>
                </div>
              ))}
            </div>
          </div>

          <div style={{ ...card, padding: '12px 16px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}>
            {FITNESS.map((f) => (
              <div key={f.label}>
                <span style={{ display: 'block', fontSize: 12, color: T.muted }}>{f.label}</span>
                <span style={{ fontFamily: T.display, fontSize: 28, lineHeight: 1.1 }}>{f.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <figcaption style={{ marginTop: 12, textAlign: 'center', fontSize: '0.8rem', color: 'var(--c-muted)' }}>Sample day</figcaption>
    </figure>
  );
}
