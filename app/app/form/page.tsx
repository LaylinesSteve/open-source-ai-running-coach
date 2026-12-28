'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import HubBar from '@/app/components/HubBar';
import {
  RACE_DISTANCE_OPTIONS,
  MIN_PLAN_WEEKS,
  MAX_PLAN_WEEKS,
  clampPlanWeeks,
  weeksFromNowToRaceWeek,
} from '@/lib/race-distances';
import {
  ADVANCED_FIELDS,
  DAYS,
  DISTANCES,
  GENDERS,
  GOALS,
  PLAN_TEXT_LIMITS,
  SURFACES,
  TIMES_OF_DAY,
  TRAINING_DAYS,
  type PlanSetupFields,
} from '@/lib/plan-setup';
import { planDistance, ultraLength } from '@/lib/plan-distance';
import { isUltraDistance } from '@/lib/ultra-training-prompt';
import SetupChat from './SetupChat';

function defaultWeeksForDistance(d: string): number {
  return RACE_DISTANCE_OPTIONS.find((o) => o.value === d)?.weeks ?? 12;
}

/** The width of the bar at the top: the 420 px column plus the 16 px padding of the bar on each side, so the two line up. */
const HUB_WIDTH = 452;

function FormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [raceUrl, setRaceUrl] = useState('');
  const [raceName, setRaceName] = useState('');
  const [raceDate, setRaceDate] = useState('');
  const [distance, setDistance] = useState('50K');
  // Blank means automatic: from this week through race week.
  const [planWeeks, setPlanWeeks] = useState('');
  const [goal, setGoal] = useState('');
  const [targetTime, setTargetTime] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [trainingDaysPerWeek, setTrainingDaysPerWeek] = useState('');
  const [preferredDays, setPreferredDays] = useState<string[]>([]);
  const [crossTraining, setCrossTraining] = useState<'yes' | 'no' | ''>('');
  const [crossTrainingType, setCrossTrainingType] = useState('');
  const [currentWeeklyMiles, setCurrentWeeklyMiles] = useState('');
  const [longRunDay, setLongRunDay] = useState('');
  const [injuriesOrLimitations, setInjuriesOrLimitations] = useState('');
  const [preferredTimeOfDay, setPreferredTimeOfDay] = useState('');
  const [trailVsRoad, setTrailVsRoad] = useState('');
  const [runThisDistanceBefore, setRunThisDistanceBefore] = useState<'yes' | 'no' | ''>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [raceDateGuessed, setRaceDateGuessed] = useState(false);
  /** A signed-in Athlete OS user: the plan goes to their account, and Strava is connected already. */
  const [account, setAccount] = useState(false);
  /** The race name of the plan that a new plan replaces. */
  const [currentPlan, setCurrentPlan] = useState<string | null>(null);
  /** The length of an ultra in miles. It goes with one distance: a distance that it does not fit clears it. */
  const [raceMiles, setRaceMiles] = useState('');
  const savedLength = useRef<{ distance: string | null; miles: string } | null>(null);
  const lengthFor = (d: string) => (savedLength.current?.distance === d ? savedLength.current.miles : '');
  /** The plan is a template: the coach had no calls left. */
  const [templateMade, setTemplateMade] = useState(false);

  /** The form as the setup chat sees it. */
  const form: PlanSetupFields = {
    firstName, lastName, age, gender, raceName, raceDate, planWeeks, distance, raceMiles, raceUrl, goal, targetTime,
    trainingDaysPerWeek, preferredDays, longRunDay, currentWeeklyMiles, preferredTimeOfDay, trailVsRoad,
    runThisDistanceBefore, crossTraining, crossTrainingType, injuriesOrLimitations, additionalInfo,
  };

  const pickDistance = (d: string) => {
    if (d === latest.current.distance) return;
    setDistance(d);
    // A length that fits the new distance stays: 55 miles goes with "50 Mile". Another length would contradict it.
    const typed = ultraLength(latest.current.raceMiles);
    const fits = typed !== null && planDistance({ type: 'race', distance: 'Ultra', ultraMiles: typed }) === d;
    if (!fits) setRaceMiles(lengthFor(d));
  };

  /** Copy the fields that the setup chat filled in into the form. */
  const fill = (f: Partial<PlanSetupFields>, dateGuessed: boolean) => {
    if (f.firstName !== undefined) setFirstName(f.firstName);
    if (f.lastName !== undefined) setLastName(f.lastName);
    if (f.age !== undefined) setAge(f.age);
    if (f.gender !== undefined) setGender(f.gender);
    if (f.raceName !== undefined) setRaceName(f.raceName);
    if (f.raceDate !== undefined) {
      setRaceDate(f.raceDate);
      setRaceDateGuessed(dateGuessed);
    }
    if (f.planWeeks !== undefined) setPlanWeeks(f.planWeeks);
    if (f.distance !== undefined) pickDistance(f.distance);
    if (f.raceMiles !== undefined) setRaceMiles(f.raceMiles);
    if (f.raceUrl !== undefined) setRaceUrl(f.raceUrl);
    if (f.goal !== undefined) setGoal(f.goal);
    if (f.targetTime !== undefined) setTargetTime(f.targetTime);
    if (f.trainingDaysPerWeek !== undefined) setTrainingDaysPerWeek(f.trainingDaysPerWeek);
    if (f.preferredDays !== undefined) setPreferredDays(f.preferredDays);
    if (f.longRunDay !== undefined) setLongRunDay(f.longRunDay);
    if (f.currentWeeklyMiles !== undefined) setCurrentWeeklyMiles(f.currentWeeklyMiles);
    if (f.preferredTimeOfDay !== undefined) setPreferredTimeOfDay(f.preferredTimeOfDay);
    if (f.trailVsRoad !== undefined) setTrailVsRoad(f.trailVsRoad);
    if (f.runThisDistanceBefore !== undefined) setRunThisDistanceBefore(f.runThisDistanceBefore);
    if (f.crossTraining !== undefined) setCrossTraining(f.crossTraining);
    if (f.crossTrainingType !== undefined) setCrossTrainingType(f.crossTrainingType);
    if (f.injuriesOrLimitations !== undefined) setInjuriesOrLimitations(f.injuriesOrLimitations);
    if (f.additionalInfo !== undefined) setAdditionalInfo(f.additionalInfo);
    if (ADVANCED_FIELDS.some((key) => f[key] !== undefined)) setAdvancedOpen(true);
  };

  // The answers of the setup of a signed-in user. They fill only the fields that the user did not touch.
  const latest = useRef(form);
  latest.current = form;
  const firstDistance = useRef(distance);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const res = await fetch('/api/plan/create').catch(() => null);
      const data = (res?.ok ? await res.json().catch(() => null) : null) as {
        account?: 'user' | null;
        fields?: Partial<PlanSetupFields>;
        currentPlan?: string;
        ultraMiles?: number;
      } | null;
      if (!alive || data?.account !== 'user') return;
      setAccount(true);
      setCurrentPlan(data.currentPlan ?? null);
      // The distance that the user picked on the Plan tab is newer than the saved answer.
      const picked = searchParams.get('distance') ?? '';
      const fields = { ...data.fields, ...(DISTANCES.includes(picked) ? { distance: picked } : {}) };
      // The miles of the card are newer than the saved ones, in the same way.
      const miles = ultraLength(searchParams.get('miles')) ?? ultraLength(data.ultraMiles);
      if (miles) savedLength.current = { distance: planDistance({ type: 'race', distance: 'Ultra', ultraMiles: miles }), miles: String(miles) };
      const now = latest.current;
      const open = Object.entries(fields).filter(([key]) =>
        key === 'distance' ? now.distance === firstDistance.current && !now.raceMiles : now[key as keyof PlanSetupFields] === ''
      );
      const filled = Object.fromEntries(open) as Partial<PlanSetupFields>;
      fill(filled, false);
      if (!now.raceMiles) setRaceMiles(lengthFor(filled.distance ?? now.distance));
    })();
    return () => {
      alive = false;
    };
    // One time, on load.
  }, []);
  const toggleDay = (day: string) => {
    setPreferredDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  };

  useEffect(() => {
    const err = searchParams.get('error');
    if (err === 'strava_denied') setError('Strava authorization was cancelled.');
    if (err === 'strava_failed') setError('Strava connection failed. Try again.');
  }, [searchParams]);

  const raceDateTrimmed = raceDate.trim();
  const suggestedWeeksFromRace = raceDateTrimmed ? weeksFromNowToRaceWeek(raceDateTrimmed) : null;
  const autoWeeks = suggestedWeeksFromRace ?? defaultWeeksForDistance(distance);
  const typedWeeks = parseInt(planWeeks, 10);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/plan/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: firstName.trim() || undefined,
          lastName: lastName.trim() || undefined,
          age: age.trim() ? parseInt(age, 10) : undefined,
          gender: gender.trim() || undefined,
          raceUrl: raceUrl.trim(),
          raceName: raceName.trim() || distance || '50K',
          raceDate: raceDate.trim(),
          distance: distance || '50K',
          weeks: clampPlanWeeks(Number.isFinite(typedWeeks) ? typedWeeks : autoWeeks),
          goal: goal.trim() || undefined,
          targetTime: targetTime.trim() || undefined,
          additionalInfo: additionalInfo.trim() || undefined,
          trainingDaysPerWeek: trainingDaysPerWeek.trim() ? parseInt(trainingDaysPerWeek, 10) : undefined,
          preferredDays: preferredDays.length ? preferredDays : undefined,
          crossTraining: crossTraining === 'yes' ? true : crossTraining === 'no' ? false : undefined,
          crossTrainingType: crossTraining === 'yes' ? crossTrainingType.trim() || undefined : undefined,
          currentWeeklyMiles: currentWeeklyMiles.trim() || undefined,
          longRunDay: longRunDay.trim() || undefined,
          injuriesOrLimitations: injuriesOrLimitations.trim() || undefined,
          preferredTimeOfDay: preferredTimeOfDay.trim() || undefined,
          trailVsRoad: trailVsRoad.trim() || undefined,
          runThisDistanceBefore: runThisDistanceBefore === 'yes' ? true : runThisDistanceBefore === 'no' ? false : undefined,
          raceMiles: isUltraDistance(distance) ? raceMiles.trim() || undefined : undefined,
          replacePlan: currentPlan !== null ? true : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Failed to create plan');
        // A plan was made after this page was opened: the next submit replaces it.
        if (data.code === 'has_plan') {
          setAccount(true);
          setCurrentPlan(String(data.currentPlan ?? ''));
        }
        setLoading(false);
        return;
      }
      // The plan is in the user's account: Today and Plan show it. A full load reads the new data.
      if (data.account === 'user') {
        if (data.template) {
          setTemplateMade(true);
          setLoading(false);
          return;
        }
        window.location.href = '/app/os';
        return;
      }
      const planId = data.planId;
      // Optional: redirect to Strava to connect, then callback will go to plan page
      const connectStrava = (e.target as HTMLFormElement).querySelector<HTMLInputElement>('[name=connectStrava]')?.checked;
      if (connectStrava) {
        window.location.href = `/api/auth/strava?state=${planId}`;
        return;
      }
      router.push(`/app/plan/${planId}`);
      router.refresh();
    } catch {
      setError('Something went wrong');
      setLoading(false);
    }
  };

  if (templateMade) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--c-bg)', color: 'var(--c-text)', display: 'flex', flexDirection: 'column' }}>
        <HubBar tab="plan" width={HUB_WIDTH} />
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div role="status" style={{ width: '100%', maxWidth: 420 }}>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: 8 }}>Your starter plan is ready</h1>
          <p style={{ color: 'var(--c-muted)', fontSize: '0.95rem', lineHeight: 1.5, marginBottom: 24 }}>
            Your coach isn’t available right now, so we built this one from a standard template. It doesn’t know your Strava runs yet. Come back to this form
            a little later and your coach will write one around them.
          </p>
          <a href="/app/os" style={{ display: 'block', textAlign: 'center', padding: 12, background: 'var(--c-accent-strong)', borderRadius: 8, color: '#fff', fontWeight: 600, textDecoration: 'none' }}>
            Open my Athlete OS
          </a>
        </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--c-bg)',
        color: 'var(--c-text)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <HubBar tab="plan" width={HUB_WIDTH} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ width: '100%', maxWidth: 420 }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: 8 }}>
          Your ultra plan
        </h1>
        <p style={{ color: 'var(--c-faint)', fontSize: '0.9rem', marginBottom: 24 }}>
          We’ll build a plan from your race date—by default from this week through race week—and tailor it to your distance.
        </p>
        <SetupChat form={form} onFill={fill} />
        <form onSubmit={submit}>
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            First name
          </label>
          <input
            type="text"
            value={firstName}
            maxLength={account ? PLAN_TEXT_LIMITS.firstName : undefined}
            onChange={(e) => setFirstName(e.target.value)}
            placeholder="Your first name"
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 16,
            }}
          />
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Last name
          </label>
          <input
            type="text"
            value={lastName}
            maxLength={account ? PLAN_TEXT_LIMITS.lastName : undefined}
            onChange={(e) => setLastName(e.target.value)}
            placeholder="Your last name"
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 16,
            }}
          />
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Age (optional)
          </label>
          <input
            type="number"
            min={1}
            max={120}
            value={age}
            onChange={(e) => setAge(e.target.value)}
            placeholder="e.g. 35"
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 16,
            }}
          />
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Gender (optional)
          </label>
          <select
            value={gender}
            onChange={(e) => setGender(e.target.value)}
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 16,
            }}
          >
            <option value="">Prefer not to say</option>
            {GENDERS.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Race name
          </label>
          <input
            type="text"
            value={raceName}
            maxLength={account ? PLAN_TEXT_LIMITS.raceName : undefined}
            onChange={(e) => setRaceName(e.target.value)}
            placeholder="e.g. Ice Age Trail 50"
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 16,
            }}
          />
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Race date <span style={{ color: 'var(--c-accent)' }}>*</span>
          </label>
          <input
            type="date"
            value={raceDate}
            onChange={(e) => {
              setRaceDate(e.target.value);
              setRaceDateGuessed(false);
            }}
            required
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 16,
            }}
          />
          {raceDateGuessed && (
            <p style={{ color: 'var(--c-accent)', fontSize: '0.8rem', marginTop: -8, marginBottom: 16, lineHeight: 1.45 }}>
              The coach found this date online. Check it on the race website.
            </p>
          )}
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Plan length in weeks (optional)
          </label>
          <input
            type="number"
            inputMode="numeric"
            min={MIN_PLAN_WEEKS}
            max={MAX_PLAN_WEEKS}
            value={planWeeks}
            onChange={(e) => setPlanWeeks(e.target.value)}
            onBlur={() => {
              const v = parseInt(planWeeks, 10);
              setPlanWeeks(Number.isFinite(v) ? String(clampPlanWeeks(v)) : '');
            }}
            placeholder={raceDateTrimmed ? `${autoWeeks} (automatic)` : 'Automatic'}
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 8,
            }}
          />
          <p style={{ color: 'var(--c-faint)', fontSize: '0.8rem', marginBottom: 16, lineHeight: 1.45 }}>
            {suggestedWeeksFromRace != null ? (
              <>Leave blank and your plan runs {suggestedWeeksFromRace} weeks, from this week to race week. Enter a smaller number to start later.</>
            ) : raceDateTrimmed ? (
              <>That race date has passed or isn’t valid. Leave blank for {autoWeeks} weeks, typical for this distance.</>
            ) : (
              <>Leave blank and we’ll count the weeks from now to race day.</>
            )}
          </p>
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Race distance
          </label>
          <select
            value={distance}
            onChange={(e) => pickDistance(e.target.value)}
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 16,
            }}
          >
            {RACE_DISTANCE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {isUltraDistance(distance) && (
            <>
              <label htmlFor="race-miles" style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
                Exact race length in miles (optional)
              </label>
              <input
                id="race-miles"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                maxLength={6}
                value={raceMiles}
                onChange={(e) => setRaceMiles(e.target.value)}
                placeholder="e.g. 34"
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  background: 'var(--c-card)',
                  border: '1px solid var(--c-line-field)',
                  borderRadius: 8,
                  color: 'var(--c-text)',
                  fontSize: 16,
                  marginBottom: 16,
                }}
              />
            </>
          )}
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Link to race (optional)
          </label>
          <input
            type="url"
            value={raceUrl}
            maxLength={account ? PLAN_TEXT_LIMITS.raceUrl : undefined}
            onChange={(e) => setRaceUrl(e.target.value)}
            placeholder="https://..."
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 16,
            }}
          />
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Why are you running?
          </label>
          <select
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 16,
            }}
          >
            <option value="">Select a goal (optional)</option>
            {GOALS.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Target time (optional)
          </label>
          <input
            type="text"
            value={targetTime}
            maxLength={account ? PLAN_TEXT_LIMITS.targetTime : undefined}
            onChange={(e) => setTargetTime(e.target.value)}
            placeholder="e.g. under 7 hours, 6:30"
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 16,
            }}
          />
          <div style={{ marginBottom: 16 }}>
            <button
              type="button"
              onClick={() => setAdvancedOpen((o) => !o)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                background: 'transparent',
                border: '1px solid var(--c-line-strong)',
                borderRadius: 8,
                color: 'var(--c-muted)',
                fontSize: '0.9rem',
                padding: '10px 14px',
                cursor: 'pointer',
                width: '100%',
              }}
            >
              <span style={{ transform: advancedOpen ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }}>▶</span>
              Advanced (optional)
            </button>
            {advancedOpen && (
              <div style={{ marginTop: 16, padding: '16px 0 0', borderTop: '1px solid var(--c-line)' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
                  How many days per week do you plan to run?
                </label>
                <select
                  value={trainingDaysPerWeek}
                  onChange={(e) => setTrainingDaysPerWeek(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    background: 'var(--c-card)',
                    border: '1px solid var(--c-line-field)',
                    borderRadius: 8,
                    color: 'var(--c-text)',
                    fontSize: 16,
                    marginBottom: 16,
                  }}
                >
                  <option value="">Select</option>
                  {TRAINING_DAYS.map((n) => (
                    <option key={n} value={n}>{n} days</option>
                  ))}
                </select>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 8, color: 'var(--c-muted)' }}>
                  Best days for running (select all that apply)
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                  {DAYS.map((day) => (
                    <label key={day} style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: '0.9rem' }}>
                      <input
                        type="checkbox"
                        checked={preferredDays.includes(day)}
                        onChange={() => toggleDay(day)}
                      />
                      {day}
                    </label>
                  ))}
                </div>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
                  Preferred day for your long run?
                </label>
                <select
                  value={longRunDay}
                  onChange={(e) => setLongRunDay(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    background: 'var(--c-card)',
                    border: '1px solid var(--c-line-field)',
                    borderRadius: 8,
                    color: 'var(--c-text)',
                    fontSize: 16,
                    marginBottom: 16,
                  }}
                >
                  <option value="">Any</option>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
                  Current or typical weekly mileage?
                </label>
                <input
                  type="text"
                  value={currentWeeklyMiles}
                  maxLength={account ? PLAN_TEXT_LIMITS.currentWeeklyMiles : undefined}
                  onChange={(e) => setCurrentWeeklyMiles(e.target.value)}
                  placeholder="e.g. 15–20 mi"
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    background: 'var(--c-card)',
                    border: '1px solid var(--c-line-field)',
                    borderRadius: 8,
                    color: 'var(--c-text)',
                    fontSize: 16,
                    marginBottom: 16,
                  }}
                />
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
                  Preferred time of day to run?
                </label>
                <select
                  value={preferredTimeOfDay}
                  onChange={(e) => setPreferredTimeOfDay(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    background: 'var(--c-card)',
                    border: '1px solid var(--c-line-field)',
                    borderRadius: 8,
                    color: 'var(--c-text)',
                    fontSize: 16,
                    marginBottom: 16,
                  }}
                >
                  <option value="">Select</option>
                  {TIMES_OF_DAY.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
                  Trail vs road preference?
                </label>
                <select
                  value={trailVsRoad}
                  onChange={(e) => setTrailVsRoad(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    background: 'var(--c-card)',
                    border: '1px solid var(--c-line-field)',
                    borderRadius: 8,
                    color: 'var(--c-text)',
                    fontSize: 16,
                    marginBottom: 16,
                  }}
                >
                  <option value="">Select</option>
                  {SURFACES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
                  Have you run this distance before?
                </label>
                <select
                  value={runThisDistanceBefore}
                  onChange={(e) => setRunThisDistanceBefore(e.target.value as 'yes' | 'no' | '')}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    background: 'var(--c-card)',
                    border: '1px solid var(--c-line-field)',
                    borderRadius: 8,
                    color: 'var(--c-text)',
                    fontSize: 16,
                    marginBottom: 16,
                  }}
                >
                  <option value="">Select</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
                <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
                  Do you plan to include cross training?
                </label>
                <select
                  value={crossTraining}
                  onChange={(e) => setCrossTraining(e.target.value as 'yes' | 'no' | '')}
                  style={{
                    width: '100%',
                    padding: '12px 16px',
                    background: 'var(--c-card)',
                    border: '1px solid var(--c-line-field)',
                    borderRadius: 8,
                    color: 'var(--c-text)',
                    fontSize: 16,
                    marginBottom: 8,
                  }}
                >
                  <option value="">Select</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
                {crossTraining === 'yes' && (
                  <input
                    type="text"
                    value={crossTrainingType}
                    maxLength={account ? PLAN_TEXT_LIMITS.crossTrainingType : undefined}
                    onChange={(e) => setCrossTrainingType(e.target.value)}
                    placeholder="What type? e.g. cycling, swimming, strength"
                    style={{
                      width: '100%',
                      padding: '12px 16px',
                      background: 'var(--c-card)',
                      border: '1px solid var(--c-line-field)',
                      borderRadius: 8,
                      color: 'var(--c-text)',
                      fontSize: 16,
                      marginBottom: 16,
                      marginTop: 8,
                    }}
                  />
                )}
              </div>
            )}
          </div>
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Any injuries or limitations we should know about?
          </label>
          <input
            type="text"
            value={injuriesOrLimitations}
            maxLength={account ? PLAN_TEXT_LIMITS.injuriesOrLimitations : undefined}
            onChange={(e) => setInjuriesOrLimitations(e.target.value)}
            placeholder="e.g. knee sensitivity, asthma, none"
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 16,
            }}
          />
          <label style={{ display: 'block', fontSize: '0.85rem', marginBottom: 6, color: 'var(--c-muted)' }}>
            Anything else we should know?
          </label>
          <textarea
            value={additionalInfo}
            maxLength={account ? PLAN_TEXT_LIMITS.additionalInfo : undefined}
            onChange={(e) => setAdditionalInfo(e.target.value)}
            placeholder="Weekly schedule, other context, etc."
            rows={3}
            style={{
              width: '100%',
              padding: '12px 16px',
              background: 'var(--c-card)',
              border: '1px solid var(--c-line-field)',
              borderRadius: 8,
              color: 'var(--c-text)',
              fontSize: 16,
              marginBottom: 20,
              resize: 'vertical',
            }}
          />
          {!account && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 24 }}>
              <input type="checkbox" name="connectStrava" />
              <span style={{ fontSize: '0.9rem' }}>Connect Strava (personalize from your activity)</span>
            </label>
          )}
          {account && (
            <p style={{ color: 'var(--c-muted)', fontSize: '0.85rem', lineHeight: 1.45, marginBottom: 16 }}>
              {currentPlan !== null
                ? `This replaces your current plan${currentPlan ? ` for ${currentPlan}` : ''} in your Athlete OS.`
                : 'Your plan is built from your Strava runs and shows up in your Athlete OS.'}
            </p>
          )}
          {error && (
            <p style={{ color: 'var(--c-accent)', fontSize: '0.85rem', marginBottom: 12 }}>
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={loading}
            style={{
              width: '100%',
              padding: 12,
              background: 'var(--c-accent-strong)',
              border: 'none',
              borderRadius: 8,
              color: '#fff',
              fontWeight: 600,
              cursor: loading ? 'not-allowed' : 'pointer',
            }}
          >
            {loading ? (account ? 'Building your plan, up to a minute…' : 'Creating…') : 'Generate my plan'}
          </button>
        </form>
        <p style={{ marginTop: 20, fontSize: '0.8rem', color: 'var(--c-faint)' }}>
          <a href={account ? '/app/os' : '/'} style={{ color: 'var(--c-faint)' }}>Back</a>
          {' · '}
          <a href="/training-plan.html" style={{ color: 'var(--c-accent)' }}>Example plan</a>
        </p>
      </div>
      </div>
    </div>
  );
}

export default function FormPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', background: 'var(--c-bg)', color: 'var(--c-faint)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Loading…</div>}>
      <FormContent />
    </Suspense>
  );
}
