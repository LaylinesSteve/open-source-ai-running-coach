'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { ONBOARD_DISTANCES, type OnboardGoal } from '@/lib/onboard-types';
import { planDistance, ultraLength } from '@/lib/plan-distance';
import { PLAN_FIT_FIELDS, type OsPlanProfile } from '@/lib/os-types';
import { DAYS, PLAN_TEXT_LIMITS, SURFACES, TIMES_OF_DAY } from '@/lib/plan-setup';
import { postJson } from './gym-import';
import { T, buttonPrimary, buttonSecondary, card, cardTitle } from './theme';

const label: CSSProperties = { fontSize: 13, fontWeight: 700, letterSpacing: '0.06em', color: T.muted };
const input: CSSProperties = { minHeight: T.tap, padding: '0 12px', borderRadius: T.radiusSm, border: `1px solid ${T.lineField}`, background: T.bg, color: T.text, fontSize: 16, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' };
const muted: CSSProperties = { margin: 0, color: T.muted, fontSize: 14 };

function tomorrow(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function Chip({ on, onPick, children, name }: { on: boolean; onPick: () => void; children: ReactNode; name?: string }) {
  return (
    <button type="button" aria-pressed={on} aria-label={name} onClick={onPick} style={{ minHeight: T.tap, padding: '0 14px', borderRadius: 23, border: `2px solid ${on ? T.orange : T.line}`, background: on ? T.orangeTint : T.bg, color: T.text, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>
      {children}
    </button>
  );
}

function Field({ id, name, children }: { id: string; name: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label htmlFor={id} style={label}>{name}</label>
      {children}
    </div>
  );
}

/** The DOM id of the card, so the "Build my plan" buttons can go to it. */
export const BUILD_PLAN_ID = 'os-build-plan';

/** A plan for a user who has none: the race distance from the setup, with an optional race name and date. */
export function BuildPlanCard({ offer, today, busy }: { offer: { distance?: string; ultraMiles?: number }; today: string; busy?: boolean }) {
  const start = ONBOARD_DISTANCES.find((d) => d === offer.distance || (d === 'Half' && offer.distance === 'Half Marathon')) ?? (offer.distance ? 'Ultra' : 'Half');
  const [distance, setDistance] = useState<(typeof ONBOARD_DISTANCES)[number]>(start);
  const [ultra, setUltra] = useState(offer.ultraMiles ? String(offer.ultraMiles) : offer.distance === '50 Mile' ? '50' : offer.distance === '100K' ? '62' : offer.distance === '100 Mile' ? '100' : '31');
  const [raceName, setRaceName] = useState('');
  const [raceDate, setRaceDate] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const ultraMiles = ultraLength(ultra) ?? undefined;
  const ultraOk = distance !== 'Ultra' || ultraMiles !== undefined;

  // The full form takes the distance of this card, and the length of an ultra. The rest of the answers come from the server.
  const formDistance = planDistance({ type: 'race', distance, ...(distance === 'Ultra' && ultraOk ? { ultraMiles } : {}) });
  const formQuery = new URLSearchParams({
    ...(formDistance ? { distance: formDistance } : {}),
    ...(distance === 'Ultra' && ultraOk ? { miles: String(ultraMiles) } : {}),
  }).toString();

  async function build() {
    if (working || busy || !ultraOk) return;
    setError('');
    setWorking(true);
    try {
      // The distance of the plan comes from the saved goal, so the goal is saved first.
      const goal: OnboardGoal = { type: 'race', distance, ...(distance === 'Ultra' ? { ultraMiles } : {}) };
      const saved = await postJson('/api/os/onboard', { state: { goal } });
      if (!saved.ok) throw new Error(saved.data?.error || 'save');
      const made = await postJson('/api/os/plan', { raceName, raceDate });
      if (!made.ok) {
        setError(made.data?.error || 'The plan was not made. Try again.');
        setWorking(false);
        return;
      }
      // The page reads the new plan from the server.
      window.location.reload();
    } catch {
      setError('The plan was not made. Check your connection and try again.');
      setWorking(false);
    }
  }

  return (
    <section id={BUILD_PLAN_ID} tabIndex={-1} aria-label="Build my plan" style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14, scrollMarginTop: 16, outline: 'none' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h2 style={cardTitle}>BUILD MY PLAN</h2>
        <p style={muted}>Your coach builds it from your Strava history and your answers. It takes up to a minute.</p>
      </div>
      <div role="group" aria-label="Race distance" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {ONBOARD_DISTANCES.map((d) => (
          <Chip key={d} on={distance === d} onPick={() => setDistance(d)}>
            {d}
          </Chip>
        ))}
      </div>
      {distance === 'Ultra' && (
        <Field id="os-build-ultra" name="HOW MANY MILES?">
          <input id="os-build-ultra" type="text" inputMode="decimal" autoComplete="off" value={ultra} onChange={(e) => setUltra(e.target.value.slice(0, 5))} aria-invalid={!ultraOk} style={{ ...input, width: 110 }} />
          {!ultraOk && <span style={{ fontSize: 13, color: T.redText }}>Enter more than 26.2 miles.</span>}
        </Field>
      )}
      <Field id="os-build-name" name="RACE NAME (OPTIONAL)">
        <input id="os-build-name" type="text" autoComplete="off" maxLength={80} value={raceName} onChange={(e) => setRaceName(e.target.value)} style={input} />
      </Field>
      <Field id="os-build-date" name="RACE DATE (OPTIONAL)">
        <input id="os-build-date" type="date" min={tomorrow(today)} value={raceDate} onChange={(e) => setRaceDate(e.target.value)} style={input} />
        <span style={{ fontSize: 13, color: T.muted }}>With no date, the plan has the usual length for the distance.</span>
      </Field>
      {error && (
        <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, color: T.text, fontSize: 14 }}>
          {error}
        </p>
      )}
      <button type="button" className="os-btn" onClick={() => void build()} disabled={working || !!busy || !ultraOk} style={{ ...buttonPrimary, opacity: working || busy || !ultraOk ? 0.6 : 1 }}>
        {working ? 'Building your plan…' : 'Build my plan'}
      </button>
      {!working && (
        <Link
          href={`/app/form${formQuery ? `?${formQuery}` : ''}`}
          style={{ display: 'inline-flex', alignItems: 'center', alignSelf: 'flex-start', minHeight: T.tap, color: T.orangeText, fontSize: 14, fontWeight: 600, textUnderlineOffset: 3 }}
        >
          Add more detail in the full form
        </Link>
      )}
      {working && (
        <p role="status" style={muted}>
          Your coach reads your runs and writes each week. Keep this page open.
        </p>
      )}
    </section>
  );
}

type Draft = {
  raceName: string;
  raceUrl: string;
  targetTime: string;
  trainingDaysPerWeek: number | null;
  preferredDays: string[];
  longRunDay: string;
  preferredTimeOfDay: string;
  trailVsRoad: string;
  injuriesOrLimitations: string;
  age: string;
  additionalInfo: string;
};

const GROUPS: { id: string; title: string; hint: string; fields: (keyof Draft)[] }[] = [
  { id: 'race', title: 'Your race', hint: 'Name, link and target time', fields: ['raceName', 'raceUrl', 'targetTime'] },
  { id: 'week', title: 'Your week', hint: 'Run days, long run day, time of day', fields: ['trainingDaysPerWeek', 'preferredDays', 'longRunDay', 'preferredTimeOfDay'] },
  { id: 'ground', title: 'Your ground', hint: 'Trail or road', fields: ['trailVsRoad'] },
  { id: 'body', title: 'Your body', hint: 'Injuries, age, anything else', fields: ['injuriesOrLimitations', 'age', 'additionalInfo'] },
];

/**
 * The details of the plan form, asked after the first plan, one small group at a time.
 * A saved detail that changes the training goes to the coach as a request: the coach's change shows as a preview
 * in "Change your plan", and the plan changes only after Apply.
 */
export function TunePlanCard({ profile, busy, onAsk }: { profile: OsPlanProfile; busy?: boolean; onAsk: (request: string) => void }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>({
    raceName: profile.raceName ?? '',
    raceUrl: profile.raceUrl ?? '',
    targetTime: profile.targetTime ?? '',
    trainingDaysPerWeek: profile.trainingDaysPerWeek ?? null,
    preferredDays: profile.preferredDays ?? [],
    longRunDay: profile.longRunDay ?? '',
    preferredTimeOfDay: profile.preferredTimeOfDay ?? '',
    trailVsRoad: profile.trailVsRoad ?? '',
    injuriesOrLimitations: profile.injuriesOrLimitations ?? '',
    age: profile.age ? String(profile.age) : '',
    additionalInfo: profile.additionalInfo ?? '',
  });
  const [saving, setSaving] = useState('');
  const [note, setNote] = useState<{ group: string; text: string; error?: boolean } | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const known = PLAN_FIT_FIELDS.filter((key) => {
    const v = profile[key];
    return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== '';
  }).length;
  const total = PLAN_FIT_FIELDS.length;

  async function save(group: (typeof GROUPS)[number]) {
    if (saving || busy) return;
    setNote(null);
    setSaving(group.id);
    const body: Record<string, unknown> = {};
    // Each field of the group goes to the server: an empty value removes the stored one.
    for (const key of group.fields) {
      const value = draft[key];
      body[key] = key === 'age' ? (String(value).trim() ? Number(value) : null) : value;
    }
    try {
      const { ok, data } = await postJson<{ request?: string }>('/api/os/plan/profile', { profile: body });
      if (!ok) setNote({ group: group.id, text: data?.error || 'Not saved. Try again.', error: true });
      else {
        setNote({ group: group.id, text: data?.request ? 'Saved. Your coach is looking at what this changes: see "Change your plan".' : 'Saved.' });
        if (data?.request) onAsk(data.request);
        router.refresh();
      }
    } catch {
      setNote({ group: group.id, text: 'Not saved. Check your connection and try again.', error: true });
    }
    setSaving('');
  }

  const dayChips = (selected: string[], onToggle: (day: string) => void, group: string) => (
    <div role="group" aria-label={group} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {DAYS.map((d) => (
        <Chip key={d} on={selected.includes(d)} onPick={() => onToggle(d)}>
          {d}
        </Chip>
      ))}
    </div>
  );

  return (
    <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h2 style={cardTitle}>TUNE YOUR PLAN</h2>
        <p style={muted}>
          Your coach knows {known} of {total} details. Each one you add makes the plan fit you better.
        </p>
        <div role="progressbar" aria-label="Plan fit" aria-valuemin={0} aria-valuemax={total} aria-valuenow={known} style={{ height: 10, borderRadius: 5, background: T.subtle, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${(known / total) * 100}%`, borderRadius: 5, background: T.green }} />
        </div>
      </div>
      {GROUPS.map((group) => (
        <details key={group.id} style={{ borderTop: `1px solid ${T.line}` }}>
          <summary style={{ minHeight: T.tap, padding: '12px 0', cursor: 'pointer', fontWeight: 700 }}>
            {group.title} <span style={{ fontWeight: 400, color: T.muted, fontSize: 14 }}>· {group.hint}</span>
          </summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 12 }}>
            {group.id === 'race' && (
              <>
                <Field id="os-tune-name" name="RACE NAME">
                  <input id="os-tune-name" type="text" autoComplete="off" maxLength={PLAN_TEXT_LIMITS.raceName} value={draft.raceName} onChange={(e) => set('raceName', e.target.value)} style={input} />
                </Field>
                <Field id="os-tune-url" name="RACE LINK">
                  <input id="os-tune-url" type="url" inputMode="url" autoComplete="off" maxLength={PLAN_TEXT_LIMITS.raceUrl} placeholder="https://" value={draft.raceUrl} onChange={(e) => set('raceUrl', e.target.value)} style={input} />
                </Field>
                <Field id="os-tune-time" name="TARGET TIME">
                  <input id="os-tune-time" type="text" autoComplete="off" maxLength={PLAN_TEXT_LIMITS.targetTime} placeholder="For example: under 2 hours" value={draft.targetTime} onChange={(e) => set('targetTime', e.target.value)} style={input} />
                </Field>
              </>
            )}
            {group.id === 'week' && (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={label}>RUN DAYS A WEEK</span>
                  <div role="group" aria-label="Run days a week" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {[2, 3, 4, 5, 6, 7].map((n) => (
                      <Chip key={n} on={draft.trainingDaysPerWeek === n} onPick={() => set('trainingDaysPerWeek', n)} name={`${n} days`}>
                        {n}
                      </Chip>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={label}>BEST RUN DAYS</span>
                  {dayChips(draft.preferredDays, (d) => set('preferredDays', draft.preferredDays.includes(d) ? draft.preferredDays.filter((x) => x !== d) : [...draft.preferredDays, d]), 'Best run days')}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={label}>LONG RUN DAY</span>
                  {dayChips(draft.longRunDay ? [draft.longRunDay] : [], (d) => set('longRunDay', draft.longRunDay === d ? '' : d), 'Long run day')}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={label}>TIME OF DAY</span>
                  <div role="group" aria-label="Time of day" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {TIMES_OF_DAY.map((t) => (
                      <Chip key={t} on={draft.preferredTimeOfDay === t} onPick={() => set('preferredTimeOfDay', draft.preferredTimeOfDay === t ? '' : t)}>
                        {t}
                      </Chip>
                    ))}
                  </div>
                </div>
              </>
            )}
            {group.id === 'ground' && (
              <div role="group" aria-label="Trail or road" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {SURFACES.map((s) => (
                  <Chip key={s} on={draft.trailVsRoad === s} onPick={() => set('trailVsRoad', draft.trailVsRoad === s ? '' : s)}>
                    {s}
                  </Chip>
                ))}
              </div>
            )}
            {group.id === 'body' && (
              <>
                <Field id="os-tune-injury" name="INJURIES OR LIMITS">
                  <textarea id="os-tune-injury" rows={2} maxLength={PLAN_TEXT_LIMITS.injuriesOrLimitations} value={draft.injuriesOrLimitations} onChange={(e) => set('injuriesOrLimitations', e.target.value)} style={{ ...input, minHeight: 72, padding: '10px 12px', resize: 'vertical' }} />
                </Field>
                <Field id="os-tune-age" name="AGE">
                  <input id="os-tune-age" type="text" inputMode="numeric" autoComplete="off" maxLength={3} value={draft.age} onChange={(e) => set('age', e.target.value.replace(/\D/g, ''))} style={{ ...input, width: 110 }} />
                </Field>
                <Field id="os-tune-more" name="ANYTHING ELSE">
                  <textarea id="os-tune-more" rows={2} maxLength={PLAN_TEXT_LIMITS.additionalInfo} value={draft.additionalInfo} onChange={(e) => set('additionalInfo', e.target.value)} style={{ ...input, minHeight: 72, padding: '10px 12px', resize: 'vertical' }} />
                </Field>
              </>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
              <button type="button" className="os-btn" onClick={() => void save(group)} disabled={!!saving || !!busy} style={{ ...buttonSecondary, opacity: saving || busy ? 0.6 : 1 }}>
                {saving === group.id ? 'Saving…' : 'Save'}
              </button>
              {note?.group === group.id && (
                <span role={note.error ? 'alert' : 'status'} style={{ fontSize: 14, color: note.error ? T.redText : T.greenText, fontWeight: 600 }}>
                  {note.text}
                </span>
              )}
            </div>
          </div>
        </details>
      ))}
    </section>
  );
}
