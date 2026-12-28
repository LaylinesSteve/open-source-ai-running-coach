'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { RACE_MILES, raceEstimateSec, raceTimeText, type Finding } from '@/lib/findings';
import { ONBOARD_DISTANCES, type OnboardGoal, type OnboardGym, type OnboardView } from '@/lib/onboard-types';
import GarminConnect from '../GarminConnect';
import { T, buttonPrimary, buttonSecondary } from '../theme';
import ThemeToggle from '@/app/components/ThemeToggle';

type Step = 'read' | 'findings' | 'goal' | 'gym' | 'watch' | 'week';
const QUESTION_STEPS: Step[] = ['findings', 'goal', 'gym', 'watch', 'week'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const CSS = `
  .os-start *, .os-start *::before, .os-start *::after { box-sizing: border-box; }
  .os-start button, .os-start input { font-family: inherit; }
  .os-start :focus-visible { outline: 2px solid ${T.text}; outline-offset: 2px; }
  @keyframes os-start-pop { from { transform: scale(0.94); opacity: 0.4; } }
  .os-start-pop { animation: os-start-pop 0.35s ease-out; }
  @media (prefers-reduced-motion: reduce) { .os-start-pop { animation: none; } }
`;

const title: CSSProperties = { margin: 0, fontFamily: T.display, fontWeight: 400, fontSize: 44, lineHeight: 1, letterSpacing: '0.01em' };
const label: CSSProperties = { fontSize: 13, fontWeight: 700, letterSpacing: '0.06em', color: T.muted };
const main: CSSProperties = { ...buttonPrimary, minHeight: 54, fontSize: 17, borderRadius: 12, width: '100%' };

function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A choice with a title and one line under it. */
function Option({ on, onPick, name, sub }: { on: boolean; onPick: () => void; name: string; sub: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      style={{ minHeight: 64, padding: '10px 16px', textAlign: 'left', borderRadius: 12, border: `2px solid ${on ? T.orange : T.line}`, background: on ? T.orangeTint : T.bg, color: T.text, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 2, cursor: 'pointer' }}
    >
      <span style={{ fontSize: 16, fontWeight: 700 }}>{name}</span>
      <span style={{ fontSize: 13, color: T.muted }}>{sub}</span>
    </button>
  );
}

function FindingCard({ f }: { f: Finding }) {
  return (
    <div className="os-start-pop" style={{ border: `1px solid ${T.line}`, borderRadius: T.radius, padding: '14px 16px', display: 'grid', gridTemplateColumns: '88px minmax(0, 1fr)', gap: 12, alignItems: 'center' }}>
      <div style={{ fontFamily: T.display, fontSize: 42, lineHeight: 1, color: f.tone === 'good' ? T.greenText : T.orangeText, fontVariantNumeric: T.nums }}>{f.big}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
        <strong style={{ fontSize: 15, lineHeight: 1.25 }}>{f.title}</strong>
        <span style={{ fontSize: 13, color: T.muted }}>{f.detail}</span>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{f.fix}</span>
      </div>
    </div>
  );
}

export default function StartClient({ firstName }: { firstName?: string }) {
  const [step, setStep] = useState<Step>('read');
  const [view, setView] = useState<OnboardView | null>(null);
  const [readError, setReadError] = useState('');
  const [seen, setSeen] = useState(1);
  const [goal, setGoal] = useState<OnboardGoal>({ type: 'race', distance: 'Ultra' });
  const [ultra, setUltra] = useState('31');
  const [gym, setGym] = useState<OnboardGym>({ mode: 'days', days: [] });
  const [miles, setMiles] = useState(20);
  const [saving, setSaving] = useState(false);
  /** The watch was connected in this visit. */
  const [watch, setWatch] = useState(false);
  const [saveError, setSaveError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const started = useRef(false);
  const watchNext = useRef<HTMLButtonElement>(null);
  /** The steps that the user left with Continue. A skipped step saves no answer. */
  const answered = useRef(new Set<Step>());

  const read = useCallback(async () => {
    setReadError('');
    try {
      const today = todayYmd();
      // The first sync reads about a year of activities. The findings show only after a sync that worked:
      // an empty log from a failed sync would say that the athlete has no runs.
      let synced = false;
      let reason = '';
      for (let attempt = 0; attempt < 12 && !synced; attempt++) {
        const sync = await fetch('/api/os/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ today }) });
        const data = (await sync.json().catch(() => null)) as { error?: string; strava?: { ok?: boolean; error?: string; code?: string } } | null;
        if (sync.ok && data?.strava?.ok) synced = true;
        // Another sync of this account is in progress (a second tab): wait for it.
        else if (sync.ok && data?.strava?.code === 'locked') await new Promise((r) => setTimeout(r, 5000));
        else {
          reason = data?.strava?.error || data?.error || '';
          break;
        }
      }
      if (!synced) {
        setReadError(reason ? `Strava did not give us your runs: ${reason}` : 'Strava did not give us your runs. Try again in a minute.');
        return;
      }
      const res = await fetch(`/api/os/onboard?today=${today}`);
      if (!res.ok) throw new Error('read');
      const data = (await res.json()) as OnboardView;
      setView(data);
      if (data.state.goal) setGoal(data.state.goal);
      if (data.state.goal?.ultraMiles) setUltra(String(data.state.goal.ultraMiles));
      if (data.state.gym) setGym(data.state.gym);
      setMiles(Math.max(5, Math.round(data.state.weekGoal?.miles ?? (data.avgWeekMiles || 10))));
      setStep('findings');
    } catch {
      setReadError('We could not read your runs. Check your connection and try again.');
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void read();
  }, [read]);

  // A page that the browser shows again from its cache (Back after the save) must not keep "Saving…".
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.replace('/app/os');
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  // A new step starts at its title, for a keyboard and a screen reader.
  useEffect(() => {
    if (step !== 'read') heading.current?.focus();
  }, [step]);

  const index = QUESTION_STEPS.indexOf(step);
  const go = (delta: number, skip = false) => {
    if (delta > 0 && !skip) answered.current.add(step);
    if (delta > 0 && skip) answered.current.delete(step);
    const next = QUESTION_STEPS[index + delta];
    if (next) setStep(next);
  };

  const ultraMiles = parseFloat(ultra.replace(',', '.'));
  const ultraOk = ultraMiles > 26.2 && ultraMiles <= 250;
  const raceMiles = goal.distance === 'Ultra' ? (ultraOk ? ultraMiles : 0) : goal.distance ? RACE_MILES[goal.distance] : 0;
  const estimate = raceMiles ? raceEstimateSec(view?.effort, raceMiles) : null;
  const average = view?.avgWeekMiles ?? 0;
  const diff = miles - Math.round(average);

  /** Ends the setup. With skipWeek, no week goal is saved. */
  async function finish(skipWeek = false) {
    if (saving || !view) return;
    setSaving(true);
    setSaveError('');
    const goalOk = answered.current.has('goal') && !(goal.type === 'race' && goal.distance === 'Ultra' && !ultraOk);
    const state = {
      ...(goalOk ? { goal: goal.type === 'race' ? { ...goal, ...(goal.distance === 'Ultra' ? { ultraMiles } : {}) } : { type: goal.type } } : {}),
      ...(answered.current.has('gym') ? { gym } : {}),
      // The server sets the week of the goal from its own date.
      ...(skipWeek ? {} : { weekGoal: { miles } }),
    };
    try {
      const res = await fetch('/api/os/onboard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state, done: true }) });
      if (!res.ok) throw new Error('save');
      window.location.href = '/app/os';
    } catch {
      setSaveError('Your answers did not save. Try again.');
      setSaving(false);
    }
  }

  let body: ReactNode;
  if (step === 'read') {
    body = (
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 14 }}>
        <h1 style={title}>{readError ? 'THAT DID NOT WORK' : 'READING YOUR RUNS'}</h1>
        {readError ? (
          <>
            <p role="alert" style={{ margin: 0, color: T.text }}>{readError}</p>
            <button type="button" onClick={() => void read()} style={main}>Try again</button>
          </>
        ) : (
          <p role="status" style={{ margin: 0, color: T.muted }}>
            {firstName ? `Hi ${firstName}. ` : ''}This takes about 10 seconds. We look at your last 8 weeks.
          </p>
        )}
      </div>
    );
  } else if (step === 'findings' && view) {
    const list = view.findings;
    body = (
      <>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: T.greenText }}>
            <span aria-hidden="true">✓ </span>Strava connected. {view.runs} runs read.
          </span>
          <h1 ref={heading} tabIndex={-1} style={title}>WHAT YOUR TRAINING SAYS</h1>
          <span style={{ color: T.muted }}>Three things your run log does not show you.</span>
        </div>
        <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {list.map((f, i) =>
            i < seen ? (
              <FindingCard key={i} f={f} />
            ) : (
              <div key={i} style={{ border: `1px dashed ${T.lineStrong}`, borderRadius: T.radius, padding: '14px 16px', minHeight: 52, display: 'flex', alignItems: 'center', background: T.subtle, color: T.muted, fontWeight: 700 }}>
                Finding {i + 1}
              </div>
            )
          )}
        </div>
        {view.stravaError && view.runs === 0 && <p style={{ margin: 0, fontSize: 13, color: T.muted }}>Strava gave no activities: {view.stravaError}</p>}
        <button type="button" onClick={() => (seen < list.length ? setSeen(seen + 1) : go(1))} style={{ ...main, marginTop: 'auto' }}>
          {seen < list.length ? `Show finding ${seen + 1} of ${list.length}` : 'Fix these with a plan'}
        </button>
      </>
    );
  } else if (step === 'goal') {
    body = (
      <>
        <h1 ref={heading} tabIndex={-1} style={title}>WHAT ARE YOU TRAINING FOR?</h1>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Option on={goal.type === 'race'} onPick={() => setGoal({ type: 'race', distance: goal.distance ?? 'Ultra' })} name="A race" sub="Build to a date, week by week" />
          <Option on={goal.type === 'fit'} onPick={() => setGoal({ type: 'fit' })} name="Get fitter" sub="More miles, safely" />
          <Option on={goal.type === 'steady'} onPick={() => setGoal({ type: 'steady' })} name="Stay consistent" sub="Keep the habit, no race" />
        </div>
        {goal.type === 'race' && (
          <>
            <div role="group" aria-label="How far?" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span style={label}>HOW FAR?</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {ONBOARD_DISTANCES.map((d) => {
                  const on = goal.distance === d;
                  return (
                    <button key={d} type="button" aria-pressed={on} onClick={() => setGoal({ type: 'race', distance: d })} style={{ minHeight: T.tap, padding: '0 16px', borderRadius: 23, border: `2px solid ${on ? T.orange : T.line}`, background: on ? T.orangeTint : T.bg, color: T.text, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>
            {goal.distance === 'Ultra' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <label htmlFor="os-ultra-miles" style={label}>HOW MANY MILES?</label>
                <input id="os-ultra-miles" type="text" inputMode="decimal" autoComplete="off" value={ultra} onChange={(e) => setUltra(e.target.value.slice(0, 5))} aria-invalid={!ultraOk} style={{ width: 84, minHeight: T.tap, padding: '0 12px', borderRadius: T.radiusSm, border: `1px solid ${T.lineField}`, background: T.bg, color: T.text, fontSize: 16 }} />
                <span style={{ color: T.muted }}>mi</span>
              </div>
            )}
            {goal.distance === 'Ultra' && !ultraOk ? (
              <p style={{ margin: 0, fontSize: 14, color: T.muted }}>Enter more than 26.2 miles.</p>
            ) : (
              estimate && (
                <div style={{ borderRadius: 12, background: T.orangeTint, padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <span style={{ fontSize: 14 }}>Your fitness today says about</span>
                  <span style={{ fontFamily: T.display, fontSize: 30, lineHeight: 1, color: T.orangeText, fontVariantNumeric: T.nums }}>{raceTimeText(estimate)}</span>
                </div>
              )
            )}
          </>
        )}
        <button type="button" onClick={() => go(1)} disabled={goal.type === 'race' && goal.distance === 'Ultra' && !ultraOk} style={{ ...main, marginTop: 'auto', opacity: goal.type === 'race' && goal.distance === 'Ultra' && !ultraOk ? 0.5 : 1 }}>
          Continue
        </button>
      </>
    );
  } else if (step === 'gym') {
    body = (
      <>
        <h1 ref={heading} tabIndex={-1} style={title}>DO YOU LIFT OR TAKE CLASSES?</h1>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Option on={gym.mode === 'no'} onPick={() => setGym({ mode: 'no', days: [] })} name="No, I just run" sub="Skip the gym parts" />
          <Option on={gym.mode === 'days'} onPick={() => setGym({ mode: 'days', days: gym.days })} name="Yes, on days I choose" sub="Strength, CrossFit, yoga, anything" />
          <Option on={gym.mode === 'online'} onPick={() => setGym({ mode: 'online', days: [] })} name="My gym posts workouts online" sub="Show the workout of the day" />
        </div>
        {gym.mode === 'days' && (
          <div role="group" aria-label="Which days work for you?" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={label}>WHICH DAYS WORK FOR YOU?</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
              {DAY_NAMES.map((name, i) => {
                const on = gym.days.includes(i);
                return (
                  <button key={name} type="button" aria-pressed={on} aria-label={name} onClick={() => setGym({ mode: 'days', days: on ? gym.days.filter((d) => d !== i) : [...gym.days, i].sort() })} style={{ minHeight: T.tap, padding: 0, borderRadius: T.radiusSm, border: `2px solid ${on ? T.greenStrong : T.line}`, background: on ? T.greenStrong : T.bg, color: on ? '#FFFFFF' : T.text, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
                    {name.slice(0, 1)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {gym.mode === 'online' && <p style={{ margin: 0, fontSize: 14, color: T.muted }}>You connect your gym after setup. This part is not ready for every gym app yet.</p>}
        <button type="button" onClick={() => go(1)} style={{ ...main, marginTop: 'auto' }}>Continue</button>
      </>
    );
  } else if (step === 'watch') {
    body = (
      <>
        <h1 ref={heading} tabIndex={-1} style={title}>ADD YOUR WATCH FOR RECOVERY</h1>
        <p style={{ margin: 0, color: T.muted }}>Your watch runs already arrive through Strava. A Garmin connection adds sleep, HRV and a daily recovery reading to today&apos;s notes.</p>
        <div style={{ border: `1px solid ${watch ? T.greenLine : T.line}`, background: watch ? T.greenTint : T.bg, borderRadius: T.radius, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <strong style={{ fontSize: 17 }}>Garmin</strong>
          {watch ? (
            <p role="status" style={{ margin: 0, color: T.greenText, fontWeight: 600 }}>
              <span aria-hidden="true">✓ </span>Connected. Your recovery shows on Today.
            </p>
          ) : (
            <GarminConnect
              connected={false}
              today={view?.today ?? ''}
              onChange={() => {
                setWatch(true);
                // The form goes: the focus moves to the button of the step.
                requestAnimationFrame(() => watchNext.current?.focus());
              }}
            />
          )}
        </div>
        <p style={{ margin: 0, fontSize: 13, color: T.muted }}>No Garmin, or not now? Skip this step. You can connect later in Connections.</p>
        <button ref={watchNext} type="button" onClick={() => go(1)} style={{ ...main, marginTop: 'auto' }}>{watch ? 'Continue' : 'Not now'}</button>
      </>
    );
  } else if (step === 'week') {
    body = (
      <>
        <h1 ref={heading} tabIndex={-1} style={title}>PICK THIS WEEK&apos;S GOAL</h1>
        <p style={{ margin: 0, color: T.muted }}>{average >= 1 ? `Your average is ${Math.round(average)} miles a week. Start near it.` : 'Pick a number you are sure you can run.'}</p>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
          <button type="button" aria-label="One mile less" onClick={() => setMiles(Math.max(1, miles - 1))} style={{ width: 56, height: 56, borderRadius: '50%', border: `1px solid ${T.lineStrong}`, background: T.bg, color: T.text, fontSize: 26, fontWeight: 700, cursor: 'pointer' }}>−</button>
          <div aria-live="polite" style={{ textAlign: 'center', minWidth: 120 }}>
            <div style={{ fontFamily: T.display, fontSize: 96, lineHeight: 0.9, fontVariantNumeric: T.nums }}>{miles}</div>
            <div style={{ color: T.muted, fontSize: 14 }}>miles this week</div>
          </div>
          <button type="button" aria-label="One mile more" onClick={() => setMiles(Math.min(200, miles + 1))} style={{ width: 56, height: 56, borderRadius: '50%', border: `1px solid ${T.lineStrong}`, background: T.bg, color: T.text, fontSize: 26, fontWeight: 700, cursor: 'pointer' }}>+</button>
        </div>
        {average >= 1 && (
          <p style={{ margin: 0, borderRadius: 12, background: T.orangeTint, padding: '12px 14px', fontSize: 14 }}>
            {diff > Math.max(3, average * 0.15)
              ? `That is ${diff} miles above your average. A jump this size is a risk: build to it over two weeks.`
              : diff < -Math.max(3, average * 0.15)
                ? 'An easy week. Good after a hard block.'
                : 'Close to your average. A safe place to start.'}
          </p>
        )}
        {saveError && <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, fontSize: 14 }}>{saveError}</p>}
        <button type="button" onClick={() => void finish()} disabled={saving} style={{ ...main, marginTop: 'auto', opacity: saving ? 0.6 : 1 }}>
          {saving ? 'Saving…' : 'Start my week'}
        </button>
      </>
    );
  }

  return (
    <main className="os-start" style={{ minHeight: '100dvh', background: T.bg, color: T.text, fontFamily: T.body, fontSize: 15, lineHeight: 1.45 }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div style={{ maxWidth: T.column, minHeight: '100dvh', margin: '0 auto', padding: '18px 24px 28px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <ThemeToggle />
        </div>
        {index >= 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <button type="button" onClick={() => go(-1)} disabled={index === 0} style={{ ...buttonSecondary, border: 0, padding: '0 4px', minHeight: T.tap, color: T.muted, fontSize: 14, visibility: index === 0 ? 'hidden' : 'visible' }}>
                <span aria-hidden="true">← </span>Back
              </button>
              <span style={label}>STEP {index + 1} OF {QUESTION_STEPS.length}</span>
              <button type="button" onClick={() => (step === 'week' ? void finish(true) : go(1, true))} disabled={saving} style={{ ...buttonSecondary, border: 0, padding: '0 4px', minHeight: T.tap, color: T.muted, fontSize: 14, textDecoration: 'underline', visibility: step === 'findings' ? 'hidden' : 'visible' }}>
                Skip
              </button>
            </div>
            <div role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={QUESTION_STEPS.length} aria-valuenow={index + 1} style={{ height: 8, borderRadius: 4, background: T.subtle, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${((index + 1) / QUESTION_STEPS.length) * 100}%`, borderRadius: 4, background: T.orange, transition: 'width 0.3s' }} />
            </div>
          </div>
        )}
        {body}
      </div>
    </main>
  );
}
