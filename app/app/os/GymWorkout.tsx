'use client';

import { legLoadOf, sectionsForLevel } from '@/lib/gym';
import { GYM_LEVELS, GYM_LEVEL_LABELS, type GymClass, type GymLevel, type GymSection } from '@/lib/os-types';

const DISPLAY_FONT = '"Bebas Neue", sans-serif';
const note = { margin: 0, color: '#a3a3a3', fontSize: '0.9rem' } as const;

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
        <h4 style={{ margin: 0, fontFamily: DISPLAY_FONT, fontWeight: 400, fontSize: '1.15rem', letterSpacing: '0.03em', color: '#f5f5f5' }}>
          {section.title}
        </h4>
      )}
      {/* Gym text comes from a third party, so it is shown as plain text only. */}
      {section.text && (
        <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#d4d4d4', fontSize: '0.92rem', lineHeight: 1.5 }}>
          {section.text}
        </p>
      )}
      {section.timer && (
        <p style={{ margin: 0, color: '#737373', fontSize: '0.8rem', fontVariantNumeric: 'lining-nums tabular-nums' }}>
          Timer: {timerLine(section.timer)}
        </p>
      )}
      {section.myScore && (
        <p style={{ margin: 0, color: '#22c55e', fontSize: '0.85rem', fontVariantNumeric: 'lining-nums tabular-nums' }}>
          Your score: {section.myScore}
        </p>
      )}
      {section.myPr && (
        <p style={{ margin: 0, color: '#a3a3a3', fontSize: '0.85rem', fontVariantNumeric: 'lining-nums tabular-nums' }}>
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
  const isExtra = (s: GymSection) => s.kind === 'info' || s.kind === 'warmup' || s.kind === 'cooldown';
  const main = compact
    ? sections.filter((s) => s.kind === 'strength' || s.kind === 'metcon')
    : sections.filter((s) => !isExtra(s));
  const extra = compact ? [] : sections.filter(isExtra);
  const showTabs = Boolean(onLevel) && gymClass.sections.some((s) => s.level);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <style>{`
        .os-level-tab:hover { border-color: #737373; }
        .os-gym-extra > summary { cursor: pointer; }
        .os-gym-extra > summary:hover { color: #f5f5f5; }
      `}</style>
      {(legLoad === 'heavy' || legLoad === 'moderate') && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <span
            style={{
              padding: '3px 8px',
              borderRadius: 999,
              fontSize: '0.72rem',
              fontWeight: 700,
              letterSpacing: '0.06em',
              ...(legLoad === 'heavy'
                ? { background: '#e85d04', color: '#fff', border: '1px solid #e85d04' }
                : { color: '#a3a3a3', border: '1px solid #525252' }),
            }}
          >
            {legLoad === 'heavy' ? 'LEGS HEAVY' : 'LEGS MODERATE'}
          </span>
        </div>
      )}
      {showTabs && (
        <div role="group" aria-label="Scaling level" style={{ display: 'flex', gap: 6 }}>
          {GYM_LEVELS.map((l) => {
            const on = l === level;
            return (
              <button
                key={l}
                type="button"
                className="os-level-tab"
                aria-pressed={on}
                onClick={() => onLevel?.(l)}
                style={{
                  flex: '1 1 0',
                  minHeight: 40,
                  padding: '0 8px',
                  borderRadius: 8,
                  border: `1px solid ${on ? '#e85d04' : '#404040'}`,
                  background: on ? 'rgba(232, 93, 4, 0.14)' : 'transparent',
                  color: on ? '#f5f5f5' : '#a3a3a3',
                  fontSize: '0.85rem',
                  fontWeight: 600,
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
        <details className="os-gym-extra">
          <summary style={{ color: '#a3a3a3', fontSize: '0.88rem', padding: '10px 0', minHeight: 40 }}>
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
