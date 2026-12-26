'use client';

import { isSkillTitle, legLoadOf, sectionsForLevel } from '@/lib/gym';
import { GYM_LEVELS, GYM_LEVEL_LABELS, type GymClass, type GymLevel, type GymSection } from '@/lib/os-types';

import { T } from './theme';

const note = { margin: 0, color: T.muted, fontSize: 14 } as const;
const nums = { fontVariantNumeric: T.nums } as const;

/** "05:30" to "5:30 AM". */
export function clock(hm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm);
  if (!m) return hm;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The line that opens a <details> block. The browser's own arrow stays. */
export const summaryStyle = { minHeight: T.tap, padding: '12px 0', color: T.muted, fontSize: 14, fontWeight: 600 } as const;

/** A small label in a tint: "LEGS HEAVY", "optional", "LONG RUN". */
export const pill = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '4px 10px',
  borderRadius: T.radius,
  background: T.subtle,
  color: T.muted,
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: '0.04em',
  whiteSpace: 'nowrap',
} as const;

function timerLine(timer: NonNullable<GymSection['timer']>): string {
  const parts = [timer.type];
  if (timer.rounds) parts.push(`${timer.rounds} ${timer.rounds === 1 ? 'round' : 'rounds'}`);
  if (timer.work) parts.push(`${timer.work} work`);
  if (timer.rest) parts.push(`${timer.rest} rest`);
  return parts.filter(Boolean).join(' · ');
}

function Section({ section }: { section: GymSection }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {section.title && (
        <h4 style={{ margin: 0, fontFamily: T.display, fontWeight: 400, fontSize: 20, lineHeight: 1.2, letterSpacing: '0.03em', color: T.text }}>
          {section.title}
        </h4>
      )}
      {/* Gym text comes from a third party, so it is shown as plain text only. */}
      {section.text && (
        <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: T.text, fontSize: 15, lineHeight: 1.5 }}>
          {section.text}
        </p>
      )}
      {section.timer && (
        <p style={{ margin: 0, color: T.muted, fontSize: 13, ...nums }}>
          Timer: {timerLine(section.timer)}
        </p>
      )}
      {section.myScore && (
        <p style={{ margin: 0, color: T.greenText, fontSize: 14, fontWeight: 600, ...nums }}>
          Your score: {section.myScore}
        </p>
      )}
      {section.myPr && (
        <p style={{ margin: 0, color: T.muted, fontSize: 14, ...nums }}>
          Your best{section.movement ? ` (${section.movement})` : ''}: {section.myPr}
        </p>
      )}
    </div>
  );
}

export default function GymWorkout({
  gymClass,
  level,
  onLevel,
  compact,
}: {
  gymClass: GymClass;
  level: GymLevel;
  onLevel?: (l: GymLevel) => void;
  compact?: boolean;
}) {
  if (gymClass.detail === 'hidden') {
    return <p style={note}>Your gym shows this workout closer to class time. Sync again later.</p>;
  }
  if (gymClass.detail === 'none') {
    return <p style={note}>Workout not loaded yet.</p>;
  }
  if (gymClass.detail === 'empty') {
    return <p style={note}>No workout was posted for this class.</p>;
  }

  const legLoad = legLoadOf(gymClass, level);
  const sections = sectionsForLevel(gymClass, level);
  // The skill or strength part is a main part of the class. An older sync stored one without a score as "info".
  const isSkill = (s: GymSection) => s.kind === 'strength' || (s.kind === 'info' && isSkillTitle(s.title));
  const isExtra = (s: GymSection) => !isSkill(s) && (s.kind === 'info' || s.kind === 'warmup' || s.kind === 'cooldown');
  const main = compact
    ? sections.filter((s) => isSkill(s) || s.kind === 'metcon')
    : sections.filter((s) => !isExtra(s));
  const extra = compact ? [] : sections.filter(isExtra);
  const showTabs = Boolean(onLevel) && gymClass.sections.some((s) => s.level);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      {(legLoad === 'heavy' || legLoad === 'moderate') && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <span style={legLoad === 'heavy' ? { ...pill, background: T.orangeTint, color: T.orangeText } : pill}>
            {legLoad === 'heavy' ? 'LEGS HEAVY' : 'LEGS MODERATE'}
          </span>
        </div>
      )}
      {showTabs && (
        // A segmented control: one grey track. The selected level is a white block with a dark 2 px border, so the state is not a shade only.
        <div role="group" aria-label="Scaling level" style={{ display: 'flex', gap: 3, padding: 3, borderRadius: T.radiusSm, background: T.subtle }}>
          {GYM_LEVELS.map((l) => {
            const on = l === level;
            return (
              <button
                key={l}
                type="button"
                aria-pressed={on}
                onClick={() => onLevel?.(l)}
                style={{
                  flex: '1 1 0',
                  minWidth: 0,
                  minHeight: T.tap,
                  padding: '0 6px',
                  borderRadius: T.radiusSm - 3,
                  border: `2px solid ${on ? T.text : 'transparent'}`,
                  background: on ? T.bg : 'transparent',
                  color: on ? T.text : T.muted,
                  fontSize: 14,
                  fontWeight: on ? 700 : 600,
                  cursor: 'pointer',
                }}
              >
                {GYM_LEVEL_LABELS[l]}
              </button>
            );
          })}
        </div>
      )}
      {main.map((s) => (
        <Section key={s.id} section={s} />
      ))}
      {main.length === 0 && extra.length === 0 && <p style={note}>No workout details for this class.</p>}
      {extra.length > 0 && (
        <details>
          <summary style={summaryStyle}>
            Warm-up, cool-down and notes
          </summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 4 }}>
            {extra.map((s) => (
              <Section key={s.id} section={s} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
