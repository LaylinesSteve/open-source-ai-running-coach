'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { classPlan, entryLegLoad } from '@/lib/gym';
import { stravaActivityLabel } from '@/lib/strava';
import type { GymClass, GymIntent, GymLevel, GymPick, OsSnapshot, TrainingEntry } from '@/lib/os-types';
import GymWorkout, { clock, pill, summaryStyle } from './GymWorkout';
import { T, buttonGood, buttonPrimary, buttonSecondary, card, eyebrow } from './theme';

const muted = { margin: 0, color: T.muted, fontSize: 14 } as const;
const nums = { fontVariantNumeric: T.nums } as const;
/** The big line of a card: "4 mi", "5:30 AM". */
const big = { fontFamily: T.display, fontSize: 30, lineHeight: 1.1, letterSpacing: '0.02em', ...nums } as const;

/** The small label of a card, with an optional tag beside it. */
function Label({ children, tag, color }: { children: ReactNode; tag?: string; color?: string }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      <h2 style={{ ...eyebrow, margin: 0, color: color ?? T.muted }}>{children}</h2>
      {tag && <span style={pill}>{tag}</span>}
    </div>
  );
}

/** The time, the name and the length of a class. */
function ClassHead({ gymClass, children }: { gymClass: GymClass; children?: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px' }}>
        <span style={big}>{clock(gymClass.startLocal)}</span>
        {children}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0 10px' }}>
        <span style={{ fontSize: 15, fontWeight: 700, overflowWrap: 'anywhere' }}>{gymClass.name}</span>
        {gymClass.durationMin > 0 && <span style={{ color: T.muted, fontSize: 14, ...nums }}>{gymClass.durationMin} min</span>}
      </div>
    </div>
  );
}

/** "Long run tomorrow" in the middle of a sentence: "long run tomorrow". */
function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

const KIND_WORD: Partial<Record<TrainingEntry['kind'], string>> = { gym: 'Gym', strength: 'Strength', yoga: 'Yoga', ride: 'Ride', walk: 'Walk' };

/** "Strength", "Yoga", or the sport name of Strava for a kind with no word of its own. */
function kindWord(e: TrainingEntry): string {
  if (e.kind === 'yoga' && e.strava && !/^yoga$/i.test(e.strava.sportType)) return stravaActivityLabel({ sport_type: e.strava.sportType, type: e.strava.sportType });
  return KIND_WORD[e.kind] ?? (e.strava ? stravaActivityLabel({ sport_type: e.strava.sportType, type: e.strava.sportType }) : 'Activity');
}

function Done({ children }: { children: ReactNode }) {
  return (
    <span style={{ ...pill, background: T.greenTint, color: T.greenText, fontSize: 13, letterSpacing: 0, ...nums }}>
      <span aria-hidden="true">✓&nbsp;</span>
      {children}
    </span>
  );
}

export default function TodayCard({
  snapshot,
  level,
  onLevel,
  intent,
  pick,
  onIntent,
  intentBusy,
  intentError,
  onOpenConnections,
  onBuildPlan,
}: {
  /** Opens the plan builder. Only for a signed-in user with no plan. */
  onBuildPlan?: () => void;
  /** What the gym-day rule says about today's class. Absent: the rule has no answer, so the class shows as optional. */
  pick?: GymPick;
  snapshot: OsSnapshot;
  level: GymLevel;
  onLevel: (l: GymLevel) => void;
  /** The owner's choice for today's class, with a click that is not saved yet. */
  intent?: GymIntent;
  /** null removes the choice. */
  onIntent?: (next: GymIntent | null) => void;
  intentBusy?: boolean;
  intentError?: string;
  /** Opens the Connections view the same way as the header button: from the top, with the focus on Back. */
  onOpenConnections?: () => void;
}) {
  const { plan, plannedToday, gymToday, status } = snapshot;
  // A class in today's log is done. Else only the owner's choice decides.
  const logged = !!gymToday && snapshot.entries.some((e) => e.date === snapshot.today && e.gym?.id === gymToday.id);
  const gymPlan = gymToday ? (logged ? 'done' : classPlan(gymToday, intent)) : null;
  const choose = (next: GymIntent | null) => onIntent?.(next);
  // The state of a gym day of the athlete's own, on a day with no class: a gym session in the log, the athlete's yes,
  // or the suggestion of the app. null: nothing to show.
  // A weight session counts: a user has no class connection, so most gym days arrive as one.
  const gymLogged = snapshot.entries.some((e) => e.date === snapshot.today && (e.kind === 'gym' || e.kind === 'strength'));
  // 'skip': one of the athlete's gym days that the rule does not suggest. A pick entry for a day with no class exists only for an own gym day.
  const ownGym: 'done' | 'planned' | 'declined' | 'pick' | 'skip' | null = !snapshot.gymDays?.length
    ? null
    : gymLogged
      ? 'done'
      : intent === 'yes'
        ? 'planned'
        : intent === 'no'
          ? 'declined'
          : pick?.pick
            ? 'pick'
            : pick
              ? 'skip'
              : null;
  // Sessions in today's log that are not a run and not today's class: a weight session, yoga, a ride.
  const alsoDone = snapshot.entries.filter((e) => e.date === snapshot.today && e.kind !== 'run' && !(gymToday && e.gym?.id === gymToday.id));
  // The list below names the gym session, so the plain "Done" card of an own gym day is not shown with it.
  const ownGymCard = ownGym && !(ownGym === 'done' && alsoDone.some((e) => e.kind === 'gym' || e.kind === 'strength'));
  const runsToday = snapshot.entries.filter((e) => e.date === snapshot.today && e.kind === 'run');
  const runMiles = runsToday.reduce((sum, e) => sum + (e.distanceMi ?? 0), 0);
  const ranToday = runsToday.length > 0;
  const planLink = plan && (
    <Link
      href={`/app/plan/${plan.id}`}
      style={{ display: 'inline-flex', alignItems: 'center', alignSelf: 'flex-start', minHeight: T.tap, color: T.orangeText, fontSize: 14, fontWeight: 600, textUnderlineOffset: 3 }}
    >
      Open plan
    </Link>
  );
  const ranTag = ranToday && <Done>{runMiles > 0 ? `${runMiles.toFixed(1)} mi logged` : 'Run logged'}</Done>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* The run: a card with an orange bar on its left side. */}
      <section style={{ display: 'flex', overflow: 'hidden', background: T.bg, border: `1px solid ${T.line}`, borderLeft: 0, borderRadius: T.radius }}>
        <div aria-hidden="true" style={{ width: 6, flex: 'none', background: T.orange }} />
        <div style={{ flex: 1, minWidth: 0, padding: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <Label color={T.orangeText}>RUN</Label>
          {plannedToday ? (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px' }}>
                <span style={big}>{plannedToday.dist}</span>
                {plannedToday.long && <span style={{ ...pill, background: T.orangeTint, color: T.orangeText }}>LONG RUN</span>}
                {ranTag}
              </div>
              {plannedToday.notes && <p style={{ margin: 0, color: T.text, fontSize: 15, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{plannedToday.notes}</p>}
              {plannedToday.coachTip && <p style={{ ...muted, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{plannedToday.coachTip}</p>}
              {planLink}
            </>
          ) : plan ? (
            <>
              <p style={muted}>No run planned today.</p>
              {ranTag && <div>{ranTag}</div>}
              {planLink}
            </>
          ) : snapshot.account === 'user' ? (
            <>
              <p style={{ margin: 0, fontWeight: 700 }}>{snapshot.weekGoalMiles ? `Your goal this week: ${snapshot.weekGoalMiles} miles` : 'No plan yet'}</p>
              <p style={muted}>Run when it suits you. Each run you log counts toward the week.</p>
              {onBuildPlan && (
                <button type="button" className="os-btn" onClick={onBuildPlan} style={{ ...buttonPrimary, alignSelf: 'flex-start', margin: '4px 0' }}>
                  Build my plan
                </button>
              )}
              {ranTag && <div>{ranTag}</div>}
            </>
          ) : (
            <>
              <p style={{ margin: 0, fontWeight: 700 }}>Link a plan to see today&apos;s run</p>
              <p style={muted}>
                Set <code>OS_PLAN_ID</code> to the id of your plan (the last part of its link), then redeploy.
              </p>
              {ranTag && <div>{ranTag}</div>}
            </>
          )}
        </div>
      </section>

      {/* A gym day of the athlete's own (from the setup), with no class schedule: the app suggests it when it fits the runs. */}
      {/* What the log has for today besides the run and the class. */}
      {alsoDone.length > 0 && (
        <section style={{ ...card, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Label>DONE TODAY</Label>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {alsoDone.map((e) => {
              const legs = entryLegLoad(e, level);
              const min = e.durationSec && e.durationSec > 0 ? Math.round(e.durationSec / 60) : 0;
              return (
                <li key={e.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px' }}>
                    <Done>{kindWord(e)}</Done>
                    {(legs === 'heavy' || legs === 'moderate') && (
                      <span style={legs === 'heavy' ? { ...pill, background: T.orangeTint, color: T.orangeText } : pill}>{legs === 'heavy' ? 'LEGS HEAVY' : 'LEGS MODERATE'}</span>
                    )}
                  </span>
                  <span style={{ fontSize: 15, fontWeight: 700, overflowWrap: 'anywhere' }}>{e.title}</span>
                  {(min > 0 || e.strava?.note) && (
                    <span style={{ color: T.muted, fontSize: 14, overflowWrap: 'anywhere', ...nums }}>
                      {[min > 0 ? `${min} min` : '', e.strava?.note ?? ''].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!gymToday && ownGymCard && (
        <section style={{ ...card, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {ownGym === 'done' ? (
            <>
              <Label>GYM</Label>
              <div>
                <Done>Done</Done>
              </div>
            </>
          ) : ownGym === 'planned' ? (
            <>
              <Label>GYM</Label>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <p style={{ margin: 0, fontWeight: 700 }}>You are going to the gym today</p>
                {onIntent && (
                  <button type="button" className="os-btn" disabled={intentBusy} onClick={() => choose(null)} style={{ ...buttonSecondary, opacity: intentBusy ? 0.6 : 1 }}>
                    Undo
                  </button>
                )}
              </div>
            </>
          ) : ownGym === 'declined' ? (
            <>
              <Label>GYM</Label>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <p style={muted}>Not going to the gym today</p>
                {onIntent && (
                  <button type="button" className="os-btn" disabled={intentBusy} onClick={() => choose(null)} style={{ ...buttonSecondary, opacity: intentBusy ? 0.6 : 1 }}>
                    Undo
                  </button>
                )}
              </div>
            </>
          ) : ownGym === 'skip' ? (
            <>
              <Label>GYM</Label>
              <p style={{ ...muted, fontSize: 14, overflowWrap: 'anywhere' }}>Not a gym day: {lowerFirst(pick?.reason ?? '')}.</p>
              {onIntent && (
                <div style={{ display: 'flex' }}>
                  <button type="button" className="os-btn" disabled={intentBusy} onClick={() => choose('yes')} style={{ ...buttonSecondary, opacity: intentBusy ? 0.6 : 1 }}>
                    I&apos;m going anyway
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <Label tag="good gym day">GYM</Label>
              <p style={{ margin: 0, fontSize: 14, color: T.greenText, fontWeight: 600, overflowWrap: 'anywhere' }}>{pick?.reason}.</p>
              {onIntent && (
                <div role="group" aria-label="Are you going to the gym today?" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                  <button type="button" className="os-btn" disabled={intentBusy} onClick={() => choose('yes')} style={{ ...buttonGood, padding: '0 8px', opacity: intentBusy ? 0.6 : 1 }}>
                    I&apos;m going
                  </button>
                  <button type="button" className="os-btn" disabled={intentBusy} onClick={() => choose('no')} style={{ ...buttonSecondary, padding: '0 8px', opacity: intentBusy ? 0.6 : 1 }}>
                    Not today
                  </button>
                </div>
              )}
            </>
          )}
          {intentError && (
            <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, color: T.text, fontSize: 14 }}>
              {intentError}
            </p>
          )}
        </section>
      )}

      {/* The gym class: on the schedule only, declined, planned or done. A user with no class has no gym card: the gym connection is not open for users yet. */}
      {(gymToday || snapshot.account !== 'user') && (
      <section style={{ ...card, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {gymToday && gymPlan === 'available' && pick && !pick.pick ? (
          // Not one of the week's gym days: a quiet line. The owner can still say that they go.
          <>
            <Label>GYM</Label>
            <p style={{ ...muted, fontSize: 14, overflowWrap: 'anywhere' }}>
              {clock(gymToday.startLocal)} {gymToday.name}. Not a gym day: {lowerFirst(pick.reason)}.
            </p>
            <details>
              <summary style={summaryStyle}>Show the workout</summary>
              <div style={{ paddingTop: 4 }}>
                <GymWorkout gymClass={gymToday} level={level} onLevel={onLevel} />
              </div>
            </details>
            {onIntent && (
              <div style={{ display: 'flex' }}>
                <button type="button" className="os-btn" disabled={intentBusy} onClick={() => choose('yes')} style={{ ...buttonSecondary, opacity: intentBusy ? 0.6 : 1 }}>
                  I&apos;m going anyway
                </button>
              </div>
            )}
          </>
        ) : gymToday && gymPlan === 'available' ? (
          // On the schedule only: not a session of the day until the owner says so.
          <>
            <Label tag={pick?.pick ? 'good gym day' : 'optional'}>AT THE GYM TODAY</Label>
            <ClassHead gymClass={gymToday} />
            {pick?.pick && <p style={{ margin: 0, fontSize: 14, color: T.greenText, fontWeight: 600, overflowWrap: 'anywhere' }}>{pick.reason}.</p>}
            <details>
              <summary style={summaryStyle}>Show the workout</summary>
              <div style={{ paddingTop: 4 }}>
                <GymWorkout gymClass={gymToday} level={level} onLevel={onLevel} />
              </div>
            </details>
            {onIntent && (
              <div role="group" aria-label="Are you going to this class?" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                <button type="button" className="os-btn" disabled={intentBusy} onClick={() => choose('yes')} style={{ ...buttonGood, padding: '0 8px', opacity: intentBusy ? 0.6 : 1 }}>
                  I&apos;m going
                </button>
                <button type="button" className="os-btn" disabled={intentBusy} onClick={() => choose('no')} style={{ ...buttonSecondary, padding: '0 8px', opacity: intentBusy ? 0.6 : 1 }}>
                  Not going
                </button>
              </div>
            )}
          </>
        ) : gymToday && gymPlan === 'declined' ? (
          <>
            <Label>GYM</Label>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <p style={{ ...muted, overflowWrap: 'anywhere', minWidth: 0 }}>Not going to {gymToday.name} today</p>
              {onIntent && (
                <button type="button" className="os-btn" disabled={intentBusy} onClick={() => choose(null)} style={{ ...buttonSecondary, opacity: intentBusy ? 0.6 : 1 }}>
                  Undo
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <Label tag={gymToday && gymPlan === 'planned' && gymToday.registered ? 'registered' : undefined}>GYM</Label>
            {gymToday ? (
              <>
                <ClassHead gymClass={gymToday}>{gymPlan === 'done' ? <Done>Done</Done> : gymPlan === 'planned' && <span style={pill}>planned</span>}</ClassHead>
                <GymWorkout gymClass={gymToday} level={level} onLevel={onLevel} />
                {gymPlan === 'planned' && onIntent && (
                  <div style={{ display: 'flex' }}>
                    <button type="button" className="os-btn" disabled={intentBusy} onClick={() => choose('no')} style={{ ...buttonSecondary, opacity: intentBusy ? 0.6 : 1 }}>
                      Not going
                    </button>
                  </div>
                )}
              </>
            ) : status.gym.configured ? (
              <p style={muted}>No class on the schedule today.</p>
            ) : (
              <p style={muted}>
                Connect your gym in{' '}
                <a
                  href="#connections"
                  onClick={(e) => {
                    if (!onOpenConnections) return;
                    e.preventDefault();
                    onOpenConnections();
                  }}
                  style={{ color: T.text, fontWeight: 600, textUnderlineOffset: 3 }}
                >
                  Connections
                </a>
                .
              </p>
            )}
          </>
        )}
        {intentError && (
          <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: T.radiusSm, background: T.redTint, color: T.text, fontSize: 14 }}>
            {intentError}
          </p>
        )}
      </section>
      )}
    </div>
  );
}
