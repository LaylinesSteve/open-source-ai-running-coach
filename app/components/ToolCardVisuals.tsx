'use client';

/**
 * Sample previews for the home page tool cards. The numbers never come from a real runner:
 * the plan is the sample plan the card links to, and the week is the demo week from weekly-data.
 */
import dynamic from 'next/dynamic';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import FormCheckImage from '@/app/components/FormCheckImage';
import { DEMO_WEEKS, type WeeklySessionWeek } from '@/lib/weekly-data';
import { controlStyle, getSkin, SKIN_DECO_KEYFRAMES, SKIN_FONT_HREF, type SkinId } from '@/lib/weekly-skins';

/** Client only: browsers can round its random positions differently from the server. */
const WeeklySkinDeco = dynamic(() => import('@/app/components/WeeklySkinDeco'), { ssr: false });

const ORANGE = '#e85d04';
const GREEN = '#22c55e';
/** The two accents as text (the unit beside the big number): the bright green is 2:1 on the light card. */
const ORANGE_TEXT = 'var(--c-accent)';
const GREEN_TEXT = 'var(--c-good-text)';
const SURFACE = 'var(--c-card)';
const INK = 'var(--c-text)';
const MUTED = 'var(--c-muted)';
const DISPLAY_FONT = "'Bebas Neue', sans-serif";
const BASELINE = '1px solid color-mix(in srgb, var(--c-text) 14%, transparent)';
const PLOT_HEIGHT = 150;
const LABEL_SPACE = 20;
const SHARE_PLOT_HEIGHT = 104;
const SHARE_STAGE_HEIGHT = 344;
const THEME_MS = 3000;
const SHOWCASE_THEMES: SkinId[] = ['confetti', 'chromepop', 'glamor', 'mtv', 'americana', 'nps'];
const KM_TO_MI = 0.621371;

const smallText = { fontSize: '0.72rem', color: MUTED, fontVariantNumeric: 'lining-nums' } as const;

type Stat = { label: string; value: string; unit?: string };
type Bar = { id: string; value: number; label?: string; tick?: string; strong?: boolean };

function Panel({
  color,
  glow,
  summary,
  value,
  unit,
  note,
  chart,
  stats,
}: {
  color: string;
  glow: string;
  summary: string;
  value: string;
  unit: string;
  note: string;
  chart: ReactNode;
  stats: Stat[];
}) {
  return (
    <div
      role="img"
      aria-label={summary}
      style={{
        padding: '20px 22px 22px',
        background: `radial-gradient(120% 80% at 50% 115%, ${glow} 0%, transparent 65%), ${SURFACE}`,
        borderBottom: '1px solid color-mix(in srgb, var(--c-text) 8%, transparent)',
      }}
    >
      <p
        style={{
          margin: 0,
          fontFamily: DISPLAY_FONT,
          fontSize: '3.25rem',
          lineHeight: 1,
          letterSpacing: '0.01em',
          color: INK,
        }}
      >
        {value} <span style={{ fontSize: '1.5rem', color }}>{unit}</span>
      </p>
      <p style={{ ...smallText, margin: '4px 0 14px', fontSize: '0.82rem' }}>{note}</p>
      {chart}
      <dl
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: 12,
          margin: '18px 0 0',
        }}
      >
        {stats.map((stat) => (
          <div key={stat.label}>
            <dt style={{ ...smallText, whiteSpace: 'nowrap' }}>{stat.label}</dt>
            <dd
              style={{
                margin: '2px 0 0',
                fontFamily: DISPLAY_FONT,
                fontSize: '1.5rem',
                lineHeight: 1.1,
                color: INK,
                whiteSpace: 'nowrap',
              }}
            >
              {stat.value}
              {stat.unit && <span style={{ fontSize: '0.95rem', color: MUTED }}> {stat.unit}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Bars({ bars, color }: { bars: Bar[]; color: string }) {
  const max = Math.max(...bars.map((bar) => bar.value));
  const row = { display: 'flex', justifyContent: 'space-between', gap: 4 } as const;
  const column = { flex: '1 1 0', minWidth: 0, maxWidth: 28, display: 'flex' } as const;
  return (
    <div>
      <div style={{ ...row, alignItems: 'flex-end', height: PLOT_HEIGHT + LABEL_SPACE, borderBottom: BASELINE }}>
        {bars.map((bar) => (
          <div key={bar.id} style={{ ...column, flexDirection: 'column', alignItems: 'center', gap: 4 }}>
            {bar.label && <span style={{ ...smallText, color: INK, whiteSpace: 'nowrap' }}>{bar.label}</span>}
            <div
              style={{
                width: '100%',
                height: Math.max(3, (bar.value / max) * PLOT_HEIGHT),
                borderRadius: '4px 4px 0 0',
                background: color,
                opacity: bar.strong ? 1 : 0.5,
              }}
            />
          </div>
        ))}
      </div>
      <div style={{ ...row, marginTop: 6 }}>
        {bars.map((bar) => (
          <div key={bar.id} style={{ ...column, justifyContent: 'center' }}>
            <span style={{ ...smallText, whiteSpace: 'nowrap' }}>{bar.tick}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Long runs from public/training-plan.html, ending with the 50K. Each is at most 30% of its week. */
const SAMPLE_LONG_RUNS = [6, 7, 8, 6, 9, 10, 11, 12, 10, 7];
/** Highest weekly total in public/training-plan.html. */
const SAMPLE_PEAK_WEEK = 40;
const SAMPLE_RACE_MILES = 31;

export function PlanVisual() {
  const longest = Math.max(...SAMPLE_LONG_RUNS);
  const bars: Bar[] = [
    ...SAMPLE_LONG_RUNS.map((miles, i) => ({
      id: `week-${i + 1}`,
      value: miles,
      label: miles === longest ? String(miles) : undefined,
      tick: i === 0 ? 'Wk 1' : undefined,
    })),
    { id: 'race', value: SAMPLE_RACE_MILES, label: '50K', tick: 'Race', strong: true },
  ];
  return (
    <Panel
      color={ORANGE_TEXT}
      glow="rgba(232, 93, 4, 0.2)"
      summary="Sample 50K plan: long runs build over 11 weeks from 6 to 12 miles, each at most 30% of its week, then taper for two weeks before race day."
      value={String(bars.length)}
      unit="weeks"
      note="Sample plan: long runs building to a 50K"
      chart={<Bars bars={bars} color={ORANGE} />}
      stats={[
        { label: 'Peak week', value: String(SAMPLE_PEAK_WEEK), unit: 'mi' },
        { label: 'Longest', value: String(longest), unit: 'mi' },
        { label: 'Taper', value: '2', unit: 'wks' },
      ]}
    />
  );
}

function weekTotal(week: WeeklySessionWeek, key: 'dist' | 'time' | 'elev'): number {
  return week.sessions.reduce((total, session) => total + session[key], 0);
}

const WEEK = DEMO_WEEKS[DEMO_WEEKS.length - 1];
const WEEK_MILES = weekTotal(WEEK, 'dist') * KM_TO_MI;
const WEEK_DROP = Math.round((1 - weekTotal(WEEK, 'dist') / weekTotal(DEMO_WEEKS[DEMO_WEEKS.length - 2], 'dist')) * 100);
const WEEK_LONGEST_KM = Math.max(...WEEK.sessions.map((session) => session.dist));

/** One week of the weekly recap share card in a theme, without the controls. */
function ShareCard({ skinId, motion, onMotionEnd }: { skinId: SkinId; motion?: string; onMotionEnd?: () => void }) {
  const sharp = skinId === 'glamor';
  const heading = {
    margin: 0,
    fontFamily: 'var(--font-mono)',
    fontSize: 11,
    letterSpacing: '0.18em',
    textTransform: 'uppercase',
    color: 'var(--ink-2)',
  } as const;
  const truncated = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;
  return (
    <div
      className={motion}
      onAnimationEnd={onMotionEnd}
      style={{
        ...(getSkin(skinId).vars as CSSProperties),
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        containerType: 'inline-size',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--card)',
        color: 'var(--ink)',
      }}
    >
      <div style={{ height: 4, flexShrink: 0, background: 'var(--strip)' }} />
      <WeeklySkinDeco skinId={skinId} />
      <div style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', padding: '18px 22px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span
              style={{
                width: 44,
                height: 44,
                flexShrink: 0,
                display: 'grid',
                placeItems: 'center',
                borderRadius: sharp ? 0 : '50%',
                border: '1.5px solid var(--accent)',
                background: 'var(--tile)',
                fontFamily: 'var(--font-display)',
                fontSize: 15,
                fontWeight: 800,
              }}
            >
              MO
            </span>
            <div style={{ minWidth: 0 }}>
              <p style={{ ...truncated, margin: 0, fontFamily: 'var(--font-display)', fontSize: 15, fontWeight: 700 }}>
                Maya Okonkwo
              </p>
              <p style={{ ...heading, ...truncated, marginTop: 2, fontSize: 10, letterSpacing: '0.1em' }}>
                {WEEK.range.replace(/, \d{4}$/, '')}
              </p>
            </div>
          </div>
          <span
            className="tool-theme-chip"
            style={{
              flexShrink: 0,
              padding: '6px 10px',
              background: 'var(--chip-bg)',
              color: 'var(--accent-hi)',
              fontFamily: 'var(--font-mono)',
              fontSize: 9,
              fontWeight: 700,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
              ...controlStyle(skinId, 1),
            }}
          >
            Weekly recap
          </span>
        </div>

        <p style={{ ...heading, marginTop: 16 }}>Total distance</p>
        <p style={{ display: 'flex', alignItems: 'baseline', gap: 8, margin: '2px 0 0', fontFamily: 'var(--font-display)' }}>
          <span style={{ fontSize: 'min(60px, 16cqw)', fontWeight: 900, lineHeight: 1, letterSpacing: '-0.02em' }}>
            {WEEK_MILES.toFixed(1)}
          </span>
          <span style={{ fontSize: 24, fontWeight: 700, color: 'var(--ink-2)' }}>mi</span>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, color: 'var(--down)' }}>
            ▼ {WEEK_DROP}%
          </span>
        </p>

        <div style={{ marginTop: 'auto', paddingTop: 12 }}>
          <p style={heading}>Daily distance</p>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              gap: 8,
              height: SHARE_PLOT_HEIGHT + LABEL_SPACE,
              borderBottom: '1px solid var(--grid)',
            }}
          >
            {WEEK.sessions.map((session) => (
              <div
                key={session.day}
                style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}
              >
                {session.dist > 0 && (
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: 'var(--ink-2)' }}>
                    {(session.dist * KM_TO_MI).toFixed(1)}
                  </span>
                )}
                <div
                  style={{
                    width: '100%',
                    height: session.dist > 0 ? (session.dist / WEEK_LONGEST_KM) * SHARE_PLOT_HEIGHT : 3,
                    borderRadius: sharp ? 0 : '5px 5px 0 0',
                    background:
                      session.dist === 0
                        ? 'var(--grid)'
                        : skinId === 'mtv' || skinId === 'chromepop'
                          ? 'var(--bar-active)'
                          : 'var(--bar)',
                  }}
                />
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            {WEEK.sessions.map((session) => (
              <span
                key={session.day}
                style={{
                  flex: '1 1 0',
                  textAlign: 'center',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: 'var(--ink-2)',
                }}
              >
                {session.day}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Scrolls through a mix of the themes, alternating light and dark. */
export function WeekVisual() {
  const [index, setIndex] = useState(0);
  const [leaving, setLeaving] = useState<SkinId | null>(null);
  const [playing, setPlaying] = useState(true);
  const [hovering, setHovering] = useState(false);
  const current = SHOWCASE_THEMES[index];
  const skin = getSkin(current);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(false);
  }, []);

  useEffect(() => {
    if (!playing || hovering) return;
    const timer = setTimeout(() => {
      setLeaving(SHOWCASE_THEMES[index]);
      setIndex((index + 1) % SHOWCASE_THEMES.length);
    }, THEME_MS);
    return () => clearTimeout(timer);
  }, [index, playing, hovering]);

  return (
    <div
      onPointerEnter={(event) => setHovering(event.pointerType === 'mouse')}
      onPointerLeave={() => setHovering(false)}
      style={{ display: 'flex', flexDirection: 'column', background: SURFACE, borderBottom: '1px solid color-mix(in srgb, var(--c-text) 8%, transparent)' }}
    >
      <link rel="stylesheet" href={SKIN_FONT_HREF} precedence="default" />
      <style>{`
        ${SKIN_DECO_KEYFRAMES}
        @keyframes toolThemeIn { from { transform: translateX(100%); } to { transform: translateX(0); } }
        @keyframes toolThemeOut { from { transform: translateX(0); } to { transform: translateX(-100%); } }
        .tool-theme-in { animation: toolThemeIn 0.6s cubic-bezier(0.22, 0.61, 0.36, 1) both; }
        .tool-theme-out { animation: toolThemeOut 0.6s cubic-bezier(0.22, 0.61, 0.36, 1) both; }
        @container (max-width: 340px) {
          .tool-theme-chip { display: none; }
        }
        @media (prefers-reduced-motion: reduce) {
          .tool-theme-stage, .tool-theme-stage * { animation: none !important; }
          .tool-theme-out { display: none; }
        }
      `}</style>
      <div
        role="img"
        aria-label={`Sample share card in the ${skin.label} theme: ${WEEK_MILES.toFixed(1)} miles this week, down ${WEEK_DROP}% from last week, with daily distance bars.`}
        className="tool-theme-stage"
        style={{ position: 'relative', flex: 1, minHeight: SHARE_STAGE_HEIGHT, overflow: 'hidden' }}
      >
        {[leaving, current].map(
          (skinId) =>
            skinId && (
              <ShareCard
                key={skinId}
                skinId={skinId}
                motion={skinId === leaving ? 'tool-theme-out' : leaving ? 'tool-theme-in' : undefined}
                onMotionEnd={skinId === leaving ? () => setLeaving(null) : undefined}
              />
            )
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '6px 12px 6px 22px' }}>
        <span style={{ ...smallText, display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem' }}>
          <span aria-hidden style={{ width: 12, height: 12, borderRadius: '50%', background: skin.swatch }} />
          {skin.label} theme · Sample
        </span>
        <button
          type="button"
          onClick={() => setPlaying(!playing)}
          aria-label={playing ? 'Pause the theme preview' : 'Play the theme preview'}
          style={{ ...smallText, padding: '6px 10px', fontSize: '0.8rem', background: 'none', border: 'none', cursor: 'pointer' }}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>
    </div>
  );
}

/** A picture of the 3D map with the runner on it (the Porkies 50 mile course). */
export function CourseVisual() {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/course/card.jpg"
      alt="A 3D terrain map of a race course next to a lake. The course line links the aid stations, and a small runner stands at aid station 4."
      width={800}
      height={510}
      loading="lazy"
      style={{
        display: 'block',
        width: '100%',
        height: 'auto',
        aspectRatio: '800 / 510',
        objectFit: 'cover',
        background: '#10231a',
        borderBottom: '1px solid color-mix(in srgb, var(--c-text) 8%, transparent)',
      }}
    />
  );
}

export function FormVisual() {
  // Fills the row when the card beside it is taller; the crop keeps the runner in the center.
  return <FormCheckImage loading="lazy" style={{ height: '100%', borderBottom: '1px solid color-mix(in srgb, var(--c-text) 8%, transparent)' }} />;
}

/** Made up for the preview: a split squat part-way through, the way the tracker shows it. */
const SAMPLE_SETS = [
  { reps: 8, lb: 35, state: 'done' },
  { reps: 8, lb: 35, state: 'done' },
  { reps: 8, lb: 40, state: 'next' },
  { reps: 8, lb: 40, state: 'todo' },
] as const;

function SetGrid() {
  const cell = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: 40,
    borderRadius: 8,
    fontFamily: DISPLAY_FONT,
    fontSize: '1.3rem',
    lineHeight: 1,
  } as const;
  const rowLabel = { ...smallText, display: 'flex', alignItems: 'center', height: 40, textTransform: 'uppercase', letterSpacing: '0.06em' } as const;
  return (
    <div style={{ height: PLOT_HEIGHT + LABEL_SPACE, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 'none' }}>
          <span style={rowLabel}>Set</span>
          <span style={rowLabel}>Reps</span>
          <span style={rowLabel}>Lb</span>
        </div>
        {SAMPLE_SETS.map((set, i) => {
          const pending = set.state === 'todo';
          return (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 0', minWidth: 0 }}>
              <span
                style={{
                  ...cell,
                  background: set.state === 'done' ? GREEN : set.state === 'next' ? ORANGE : 'transparent',
                  border: `1px solid ${set.state === 'done' ? GREEN : set.state === 'next' ? ORANGE : 'color-mix(in srgb, var(--c-text) 20%, transparent)'}`,
                  color: set.state === 'done' ? '#052e16' : INK,
                }}
              >
                {set.state === 'done' ? '✓' : i + 1}
              </span>
              <span style={{ ...cell, border: '1px solid color-mix(in srgb, var(--c-text) 14%, transparent)', color: pending ? MUTED : INK }}>{set.reps}</span>
              <span style={{ ...cell, border: '1px solid color-mix(in srgb, var(--c-text) 14%, transparent)', color: pending ? MUTED : INK }}>{set.lb}</span>
            </div>
          );
        })}
      </div>
      <div>
        <div style={{ height: 5, borderRadius: 3, background: 'color-mix(in srgb, var(--c-text) 12%, transparent)', overflow: 'hidden' }}>
          <div style={{ width: '62%', height: '100%', borderRadius: 3, background: ORANGE }} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
          <span style={smallText}>Rest 0:56</span>
          <span style={smallText}>Next: set 3 of 4</span>
        </div>
      </div>
    </div>
  );
}

export function StrengthVisual() {
  return (
    <Panel
      color={GREEN_TEXT}
      glow="rgba(34, 197, 94, 0.16)"
      summary="Sample strength session: a Bulgarian split squat with two of four sets done at 8 reps and 35 pounds, a rest timer running, and set 3 next."
      value="2/4"
      unit="sets"
      note="Sample: Bulgarian split squat, 4 × 6-8 per side"
      chart={<SetGrid />}
      stats={[
        { label: 'Session', value: '24', unit: 'sets' },
        { label: 'Time', value: '41', unit: 'min' },
        { label: 'Lifted', value: '6,240', unit: 'lb' },
      ]}
    />
  );
}

/** Made up for the preview: a few rows of a 100 mile list. */
const SAMPLE_PACK = [
  { item: 'Soft flasks', vest: '2', wear: '', drop: '' },
  { item: 'Headlamp', vest: '', wear: '1', drop: '1' },
  { item: 'Socks', vest: '', wear: '1', drop: '3' },
  { item: 'Waffles', vest: '1', wear: '', drop: '7' },
];

function PackGrid() {
  const columns = '1fr 44px 44px 44px';
  const head = { ...smallText, textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'center' } as const;
  const cell = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: 30,
    borderRadius: 6,
    border: '1px solid color-mix(in srgb, var(--c-text) 14%, transparent)',
    fontFamily: DISPLAY_FONT,
    fontSize: '1.15rem',
    lineHeight: 1,
    color: INK,
  } as const;
  return (
    <div style={{ height: PLOT_HEIGHT + LABEL_SPACE, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
      <div style={{ display: 'grid', gridTemplateColumns: columns, gap: 6 }}>
        <span style={{ ...head, textAlign: 'left' }}>Item</span>
        <span style={head}>Vest</span>
        <span style={head}>Wear</span>
        <span style={head}>Drop</span>
      </div>
      {SAMPLE_PACK.map((row) => (
        <div key={row.item} style={{ display: 'grid', gridTemplateColumns: columns, gap: 6, alignItems: 'center' }}>
          <span style={{ color: INK, fontSize: '0.9rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.item}</span>
          <span style={{ ...cell, ...(row.vest ? { background: ORANGE, borderColor: ORANGE } : {}) }}>{row.vest}</span>
          <span style={cell}>{row.wear}</span>
          <span style={cell}>{row.drop}</span>
        </div>
      ))}
    </div>
  );
}

export function PackingVisual() {
  return (
    <Panel
      color={ORANGE_TEXT}
      glow="rgba(232, 93, 4, 0.16)"
      summary="Sample packing list for a 100 mile race: rows for soft flasks, a headlamp, socks and waffles, with the amount in the vest, worn, and in the drop bags."
      value="1.5"
      unit="L to carry"
      note="Sample: 8.9 mile gap between aid stations"
      chart={<PackGrid />}
      stats={[
        { label: 'Items', value: '57' },
        { label: 'Drop bags', value: '3' },
        { label: 'Dark', value: '9.5', unit: 'hr' },
      ]}
    />
  );
}

/** Made up for the preview: the long runs of a 50K build. 'done' was run, 'plan' is still in the plan. */
const SAMPLE_RUNGS = [
  { miles: 8, kind: 'done' },
  { miles: 12, kind: 'done' },
  { miles: 16, kind: 'done' },
  { miles: 20, kind: 'done' },
  { miles: 24, kind: 'plan' },
  { miles: SAMPLE_RACE_MILES, kind: 'race' },
] as const;
const SAMPLE_LONGEST = 20;
const TRENDS_HEIGHT = 216;

function MiniLadder() {
  // The ground is 0 miles and the top rung is the race.
  const y = (miles: number) => 10 + (miles / SAMPLE_RACE_MILES) * (TRENDS_HEIGHT - 28);
  const rail = { position: 'absolute', top: 0, bottom: 0, width: 3, borderRadius: 2, background: 'color-mix(in srgb, var(--c-text) 22%, transparent)' } as const;
  return (
    <div style={{ position: 'relative', height: TRENDS_HEIGHT }}>
      <span style={{ ...rail, left: 44 }} />
      <span style={{ ...rail, right: 0 }} />
      {SAMPLE_RUNGS.map((rung) => {
        const you = rung.miles === SAMPLE_LONGEST;
        const line = rung.kind === 'plan' ? `3px dashed ${ORANGE}` : `${rung.kind === 'race' ? 5 : 4}px solid ${GREEN}`;
        return (
          <div key={rung.miles} style={{ position: 'absolute', left: 0, right: 0, bottom: y(rung.miles), height: 0 }}>
            <span style={{ ...smallText, position: 'absolute', left: 0, width: 38, textAlign: 'right', transform: 'translateY(-50%)', lineHeight: 1, whiteSpace: 'nowrap', color: you || rung.kind === 'race' ? INK : MUTED }}>
              {rung.kind === 'race' ? '50K' : `${rung.miles} mi`}
            </span>
            <span style={{ position: 'absolute', left: 47, right: 3, transform: 'translateY(-50%)', borderTop: line }} />
            {you && (
              <span style={{ position: 'absolute', left: 'calc(47px + (100% - 50px) / 2)', transform: 'translate(-50%, -50%)', padding: '3px 8px', borderRadius: 10, background: GREEN, color: '#052e16', fontSize: '0.68rem', fontWeight: 700, lineHeight: 1 }}>
                YOU
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** One small line. `future`: the points after today, drawn as a dashed line. */
function Spark({ label, value, points, future = [], color }: { label: string; value: string; points: number[]; future?: number[]; color: string }) {
  const all = [...points, ...future];
  const min = Math.min(...all);
  const span = Math.max(...all) - min;
  const at = (v: number, i: number) => `${((i / (all.length - 1)) * 100).toFixed(1)},${(34 - ((v - min) / span) * 30).toFixed(1)}`;
  const line = { fill: 'none', stroke: color, strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round', vectorEffect: 'non-scaling-stroke' } as const;
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0 8px' }}>
        <span style={{ ...smallText, whiteSpace: 'nowrap' }}>{label}</span>
        <span style={{ ...smallText, color: INK, whiteSpace: 'nowrap' }}>{value}</span>
      </div>
      <svg viewBox="0 0 100 38" preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block', width: '100%', height: 38, marginTop: 4, overflow: 'visible' }}>
        <polyline points={points.map(at).join(' ')} {...line} />
        {future.length > 0 && (
          <polyline points={[points[points.length - 1], ...future].map((v, i) => at(v, points.length - 1 + i)).join(' ')} {...line} strokeDasharray="2 6" />
        )}
      </svg>
    </div>
  );
}

export function TrendsVisual() {
  const up = Math.round((SAMPLE_LONGEST / SAMPLE_RACE_MILES) * 100);
  return (
    <Panel
      color={GREEN_TEXT}
      glow="rgba(34, 197, 94, 0.16)"
      summary={`Sample trends: a ladder of long runs with the longest at ${SAMPLE_LONGEST} miles, ${up}% of the way to a 50K, and lines for fitness from 41 today to 52 on race day, heart rate variability at 64 milliseconds and resting heart rate at 48 beats per minute.`}
      value={`${up}%`}
      unit="of the way up"
      note={`Sample: longest run ${SAMPLE_LONGEST} mi, race ${SAMPLE_RACE_MILES} mi`}
      chart={
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1fr)', gap: 22, alignItems: 'center' }}>
          <MiniLadder />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Spark label="Fitness" value="to race day" points={[28, 30, 31, 34, 33, 37, 39, 41]} future={[44, 47, 51, 54, 52]} color={ORANGE} />
            <Spark label="HRV" value="64 ms" points={[56, 59, 55, 58, 61, 57, 60, 63, 59, 62, 60, 65, 64]} color={GREEN} />
            <Spark label="Resting HR" value="48 bpm" points={[53, 52, 53, 51, 52, 50, 51, 50, 49, 50, 48, 49, 48]} color={INK} />
          </div>
        </div>
      }
      stats={[
        { label: 'Next rung', value: '24', unit: 'mi' },
        { label: 'Race fitness', value: '52' },
        { label: 'Readiness', value: '82' },
      ]}
    />
  );
}
