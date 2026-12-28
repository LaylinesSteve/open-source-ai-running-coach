'use client';

import { useEffect, useState, useCallback, type ReactNode } from 'react';
import Link from 'next/link';
import { CourseVisual, FormVisual, PackingVisual, PlanVisual, StrengthVisual, TrendsVisual, WeekVisual } from '@/app/components/ToolCardVisuals';
import AthleteOsPreview from '@/app/components/AthleteOsPreview';
import Logo from '@/app/components/Logo';
import ThemeToggle from '@/app/components/ThemeToggle';
import { SKINS } from '@/lib/weekly-skins';
import RACES from '@/public/course/races/index.json';

const KONAMI = [38, 38, 40, 40, 37, 39, 37, 39, 66, 65]; // up up down down left right left right B A

type RaceLink = { label: string; detail?: string; href: string };

/** The races that the homepage card shows: the 50 milers. The other races are in an accordion. */
const FEATURED_RACES = ['iat50', 'porkies50'];
const raceLink = (r: { slug: string; name: string; detail: string }): RaceLink => ({
  label: r.name,
  detail: r.detail,
  href: `/race/${r.slug}`,
});

function RaceLinks({ items }: { items: RaceLink[] }) {
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
      {items.map((item) => (
        <li key={item.href}>
          <a
            href={item.href}
            style={{
              display: 'block',
              padding: '10px 14px',
              border: '1px solid color-mix(in srgb, var(--c-text) 12%, transparent)',
              borderRadius: 8,
              color: 'var(--c-text)',
              textDecoration: 'none',
              fontSize: '0.95rem',
              fontWeight: 600,
            }}
          >
            {item.label}
            {item.detail && (
              <span style={{ display: 'block', fontSize: '0.8rem', fontWeight: 400, color: 'var(--c-muted)' }}>{item.detail}</span>
            )}
          </a>
        </li>
      ))}
    </ul>
  );
}

const PLAN_HREF = '/app/form';

/** The three steps of a new Athlete OS account, in the order of the setup. */
const STEPS = [
  {
    title: 'Connect Strava',
    body: 'No password and no long form. Athlete OS reads the runs you have already done, so you never start from zero.',
  },
  {
    title: 'See where you stand',
    body: 'Get up to three plain-English findings from your own training, like how much of your week rides on one long run.',
  },
  {
    title: 'Build your plan',
    body: 'Set your race and get a week-by-week plan that fits your life. From then on, you have a coach at your fingertips who knows your runs and is ready for any question.',
  },
];

/** The tools around the Athlete OS. Each one answers a question about ultra training. */
const FEATURES: {
  question: string;
  title: string;
  visual: ReactNode;
  body: string;
  note?: string;
  link: { label: string; href: string };
  secondary?: { label: string; href: string };
  /** Needs an Athlete OS account: with accounts closed, the card has no button. */
  account?: boolean;
  /** On a wide screen the card takes the full row, with the preview beside the text. */
  wide?: boolean;
  /** A list of links above the buttons. Each one is a static page outside the Next router. */
  list?: { heading: string; items: RaceLink[]; more?: { label: string; items: RaceLink[] } };
}[] = [
  {
    question: 'How do I train for this?',
    title: 'Ultra training plan',
    visual: <PlanVisual />,
    body: 'A week-by-week build to your race date, shaped by your Strava runs: back-to-back long runs, hills, fueling practice and a proper taper. Ask the coach anything along the way.',
    note: 'Free · Takes under a minute',
    link: { label: 'Build my plan', href: PLAN_HREF },
    secondary: { label: 'View a sample 50K plan', href: '/training-plan.html' },
  },
  {
    question: 'What am I getting into?',
    title: 'Race courses in 3D',
    visual: <CourseVisual />,
    body: 'Fly the course before you run it. Step through every aid station with its cutoffs, crew access and drop bags, or make a map for your own race from its GPX file.',
    list: {
      heading: 'Races with a map',
      items: FEATURED_RACES.flatMap((slug) => RACES.filter((r) => r.slug === slug)).map(raceLink),
      more: {
        label: 'More races',
        items: RACES.filter((r) => !FEATURED_RACES.includes(r.slug)).map(raceLink),
      },
    },
    link: { label: 'Map my race', href: '/app/course' },
  },
  {
    // Only the ladder and the race-day estimate are "views you won't find": Garmin has its own HRV and sleep pages.
    question: 'Is my training working?',
    title: 'Trends and biometrics',
    visual: <TrendsVisual />,
    body: 'See your training in views you won’t find on Strava or Garmin, like a ladder of long runs that climbs to your race distance, and where your plan takes your fitness by race day. Connect your Garmin to see your HRV, resting heart rate and sleep in the same place.',
    note: 'Free · Connect Strava · Garmin optional',
    link: { label: 'See my trends', href: '/app/os#trends' },
    account: true,
    wide: true,
  },
  {
    question: 'What do I carry?',
    title: 'Ultra packing list',
    visual: <PackingVisual />,
    body: 'Water for the longest gap between aid stations, lights for the night, layers for the weather. Start from a stock list, then chat to make it yours.',
    note: 'Free · No sign-up · Download as a spreadsheet',
    link: { label: 'Build my packing list', href: '/app/packing' },
  },
  {
    question: 'Will my legs hold up?',
    title: 'Strength sessions',
    visual: <StrengthVisual />,
    body: 'Strong legs make long descents kinder. Tap sets off as you go, log reps and weight, let the rest timer run, then save a summary image for Strava.',
    note: 'Free · No sign-up or plan needed',
    link: { label: 'Try a session', href: '/app/strength' },
    secondary: { label: 'Build your own workout', href: '/app/strength/new' },
  },
  {
    question: 'Is my form holding together?',
    title: 'Running form analysis',
    visual: <FormVisual />,
    body: 'See how your cadence, ground contact time and stride change at the same pace from your watch’s .fit files, check your landing from a phone video, then ask AI what to work on.',
    note: 'Free · No sign-up · Files stay on your device',
    link: { label: 'Analyze my form', href: '/app/running-form/new' },
  },
  {
    question: 'Who gets to hear about it?',
    title: 'Weekly recap',
    visual: <WeekVisual />,
    body: `Everyone, obviously. Turn your Strava week into a card worth sharing. Pick from ${SKINS.length} visual themes, save the image and post it.`,
    note: 'Free · Connect Strava',
    link: { label: 'See my week', href: '/app/weekly' },
  },
];

/** The main action. With accounts closed, /app/os opens only for the owner, so a visitor gets the plan form. */
function HeroActions({ signupOpen }: { signupOpen: boolean }) {
  return (
    <div className="landing-actions">
      {signupOpen ? (
        <>
          {/* /app/os sends a new visitor to the welcome page and a signed-in runner to Today. */}
          <Link href="/app/os" prefetch={false} className="landing-cta">Start my Athlete OS</Link>
          <a href="#features" className="landing-link">See everything inside</a>
        </>
      ) : (
        <>
          <Link href={PLAN_HREF} className="landing-cta">Build my ultra plan</Link>
          <Link href="/app/os" prefetch={false} className="landing-link">Open Athlete OS (passkey)</Link>
        </>
      )}
    </div>
  );
}

export default function HomePage({ signupOpen }: { signupOpen: boolean }) {
  const [konamiIndex, setKonamiIndex] = useState(0);
  const [konamiFired, setKonamiFired] = useState(false);
  const [eggClicks, setEggClicks] = useState(0);
  const [egg2Revealed, setEgg2Revealed] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (konamiFired) return;
      const next = KONAMI[konamiIndex];
      if (e.keyCode === next) {
        if (konamiIndex === KONAMI.length - 1) {
          setKonamiFired(true);
        } else {
          setKonamiIndex((i) => i + 1);
        }
      } else {
        setKonamiIndex(0);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [konamiIndex, konamiFired]);

  const handleEggWordClick = useCallback(() => {
    const next = eggClicks + 1;
    setEggClicks(next);
    if (next >= 2 && !egg2Revealed) {
      setEgg2Revealed(true);
    }
  }, [eggClicks, egg2Revealed]);

  const handleHeadlineDoubleClick = useCallback(() => {
    setKonamiFired(true);
  }, []);

  return (
    <>
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes konamiCelebrate {
          0% { transform: scale(0); opacity: 0; }
          50% { transform: scale(1.1); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        .landing-hero-bg {
          background: radial-gradient(ellipse 80% 50% at 50% 120%, rgba(232, 93, 4, 0.12) 0%, transparent 50%), var(--c-bg);
        }
        .landing-cta:hover {
          transform: translateY(-2px);
          box-shadow: 0 12px 28px rgba(232, 93, 4, 0.35);
        }
        .landing-cta:active {
          transform: translateY(0);
        }
        .landing-cta {
          display: inline-block;
          padding: 14px 24px;
          font-size: 1rem;
          font-weight: 600;
          color: #fff;
          background: var(--c-accent-strong);
          border-radius: 8px;
          text-decoration: none;
          transition: transform 0.2s ease, box-shadow 0.2s ease;
        }
        .egg-word { cursor: pointer; user-select: none; }
        .egg-word:hover { color: var(--c-accent); }
        .landing-link { color: var(--c-soft); font-size: 0.95rem; text-underline-offset: 3px; }
        .landing-cta:focus-visible, .landing-link:focus-visible { outline: 2px solid var(--c-text); outline-offset: 3px; }
        .landing-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 22px; }
        .landing-hero {
          max-width: 1080px;
          margin: 0 auto;
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 48px;
          justify-items: center;
          align-items: center;
        }
        .landing-steps {
          list-style: none;
          margin: 0 auto;
          padding: 0;
          max-width: 1000px;
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
          gap: 36px;
        }
        .landing-h2 {
          font-family: 'Bebas Neue', sans-serif;
          font-size: clamp(2.25rem, 6vw, 3.25rem);
          font-weight: 400;
          letter-spacing: 0.02em;
          line-height: 1;
          text-align: center;
          margin: 0 0 14px;
        }
        .landing-lede {
          max-width: 560px;
          margin: 0 auto 44px;
          text-align: center;
          color: var(--c-muted);
          font-size: 1.05rem;
          line-height: 1.55;
        }
        @media (min-width: 900px) {
          .landing-hero { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 48px; }
          .landing-hero h1 { font-size: clamp(3rem, 6vw, 4.35rem) !important; }
        }
        @media (prefers-reduced-motion: reduce) {
          .landing-cta, .landing-cta:hover { transition: none; transform: none; }
        }
        .landing-tools {
          margin: 0 auto;
          position: relative;
          z-index: 1;
          width: 100%;
          max-width: 560px;
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 20px;
          text-align: left;
        }
        .landing-tool {
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }
        @media (min-width: 960px) {
          .landing-tools {
            max-width: 1000px;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            row-gap: 0;
          }
          /* Each card spans three shared rows (title, preview, text) so the pair in a row lines up.
             Row gap stays 0 inside a card, so the space between the two rows of cards is a margin. */
          .landing-tool {
            display: grid;
            grid-row: span 3;
            grid-template-rows: subgrid;
            margin-bottom: 20px;
          }
          .landing-tool-wide {
            grid-column: 1 / -1;
            grid-row: span 1;
            grid-template-rows: auto 1fr;
            grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
          }
          .landing-tool-wide > :first-child { grid-column: 1 / -1; }
        }
        .landing-tool-card {
          transition: border-color 0.2s, background 0.2s;
        }
        .landing-tool-card:hover {
          border-color: rgba(232, 93, 4, 0.55);
          background: color-mix(in srgb, var(--c-text) 5%, transparent);
        }
        .landing-hero-github-link { color: var(--c-accent-text); text-underline-offset: 3px; }
        .landing-hero-github-link:focus-visible { outline: 2px solid var(--c-text); outline-offset: 3px; }
      `}</style>

      <div
        style={{
          minHeight: '100vh',
          background: 'var(--c-bg)',
          color: 'var(--c-text)',
          fontFamily: "'Syne', system-ui, sans-serif",
        }}
      >
        <section className="landing-hero-bg" style={{ padding: 'clamp(24px, 4vw, 44px) 24px clamp(56px, 9vw, 104px)' }}>
          <div style={{ maxWidth: 1080, margin: '0 auto clamp(36px, 6vw, 64px)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <Logo height={32} />
            <ThemeToggle />
          </div>
          <div className="landing-hero">
            <div style={{ justifySelf: 'stretch' }}>
              <p style={{ margin: '0 0 14px', color: 'var(--c-accent-text)', fontWeight: 700, fontSize: '1rem' }}>
                Athlete OS for ultra runners
              </p>
              <h1
                style={{
                  fontFamily: "'Bebas Neue', sans-serif",
                  // Each of the three lines stays on one line, down to a 320 px phone.
                  fontSize: 'clamp(2rem, 10.8vw, 5.25rem)',
                  fontWeight: 400,
                  letterSpacing: '0.01em',
                  lineHeight: 0.92,
                  margin: '0 0 22px',
                }}
              >
                Ultra Training Plan.
                <br />
                Connected Coach.
                <br />
                <span onDoubleClick={handleHeadlineDoubleClick} style={{ color: 'var(--c-accent)' }}>
                  Free and Open Source.
                </span>
              </h1>
              <p style={{ fontSize: 'clamp(1.05rem, 2.2vw, 1.2rem)', color: 'var(--c-muted)', maxWidth: 500, margin: '0 0 30px', lineHeight: 1.55 }}>
                Ultra training is a lot to balance. Athlete OS turns your Strava runs into one clear page each day: what to run, how to fuel and when to back off, with a coach who knows your training.
              </p>
              <HeroActions signupOpen={signupOpen} />
              {!signupOpen && (
                <p style={{ margin: '20px 0 0', fontSize: '0.9rem', color: 'var(--c-muted)', lineHeight: 1.5 }}>
                  New Athlete OS accounts aren’t open on this site yet. The tools below are free to use today.
                </p>
              )}
              <div style={{ margin: '30px 0 0', padding: '2px 0 2px 16px', borderLeft: '3px solid var(--c-accent)', maxWidth: 500 }}>
                <p style={{ margin: '0 0 4px', fontSize: '1.2rem', fontWeight: 700 }}>No subscription, no paywall</p>
                <p style={{ margin: 0, fontSize: '0.95rem', color: 'var(--c-muted)', lineHeight: 1.5 }}>
                  All the code is public, so you can see how it works or run your own.{' '}
                  <a
                    href="https://github.com/LaylinesSteve/open-source-ai-running-coach"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="landing-hero-github-link"
                  >
                    See the code on GitHub
                  </a>
                </p>
              </div>
            </div>
            <AthleteOsPreview />
          </div>
        </section>

        <section style={{ padding: 'clamp(56px, 8vw, 96px) 24px', borderTop: '1px solid var(--c-line)' }}>
          <h2 className="landing-h2">From your last run to your next ultra</h2>
          <p className="landing-lede">Whether it’s your first 50K or your next 100 miler, start with the running you already do.</p>
          <ol className="landing-steps">
            {STEPS.map((step, i) => (
              <li key={step.title}>
                <span aria-hidden="true" style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '2.75rem', lineHeight: 1, color: 'var(--c-accent)' }}>
                  {i + 1}
                </span>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '8px 0 8px' }}>{step.title}</h3>
                <p style={{ margin: 0, color: 'var(--c-muted)', lineHeight: 1.55 }}>{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" style={{ padding: 'clamp(56px, 8vw, 96px) 24px 48px', borderTop: '1px solid var(--c-line)' }}>
          <h2 className="landing-h2">Train with Confidence</h2>
          <p className="landing-lede">Ultras come with new questions and challenges. Prepare for your race with tools designed to build ultra fitness, knowledge and confidence.</p>

          <div className="landing-tools">
            {FEATURES.map((tool) => (
              <div
                key={tool.title}
                className={`landing-tool landing-tool-card${tool.wide ? ' landing-tool-wide' : ''}`}
                style={{
                  background: 'color-mix(in srgb, var(--c-text) 3%, transparent)',
                  borderRadius: 20,
                  border: '1px solid color-mix(in srgb, var(--c-text) 8%, transparent)',
                }}
              >
                <div style={{ padding: '20px 24px', borderBottom: '1px solid color-mix(in srgb, var(--c-text) 8%, transparent)' }}>
                  <p style={{ margin: '0 0 4px', color: 'var(--c-accent-text)', fontSize: '0.95rem', fontWeight: 600 }}>{tool.question}</p>
                  <h3 style={{ fontSize: '1.45rem', fontWeight: 700, margin: 0 }}>{tool.title}</h3>
                </div>
                {tool.visual}
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: '22px 24px 26px' }}>
                  <p style={{ fontSize: '1rem', color: 'var(--c-muted)', lineHeight: 1.55, margin: '0 0 12px' }}>{tool.body}</p>
                  {tool.note && (
                    <p style={{ fontSize: '0.85rem', color: 'var(--c-muted)', margin: '0 0 18px' }}>{tool.note}</p>
                  )}
                  {tool.list && (
                    <div style={{ margin: '0 0 18px' }}>
                      <p style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--c-muted)', margin: '0 0 8px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        {tool.list.heading}
                      </p>
                      <RaceLinks items={tool.list.items} />
                      {tool.list.more && tool.list.more.items.length > 0 && (
                        <details className="race-more" style={{ marginTop: 8 }}>
                          <summary
                            style={{
                              padding: '10px 14px',
                              border: '1px solid color-mix(in srgb, var(--c-text) 12%, transparent)',
                              borderRadius: 8,
                              color: 'var(--c-muted)',
                              fontSize: '0.9rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            {tool.list.more.label} ({tool.list.more.items.length})
                          </summary>
                          <div style={{ marginTop: 8 }}>
                            <RaceLinks items={tool.list.more.items} />
                          </div>
                        </details>
                      )}
                    </div>
                  )}
                  <div style={{ marginTop: 'auto', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
                    {(signupOpen || !tool.account) && (
                      <Link href={tool.link.href} prefetch={tool.account ? false : undefined} className="landing-cta" style={{ padding: '13px 22px', fontSize: '0.95rem' }}>
                        {tool.link.label}
                      </Link>
                    )}
                    {tool.secondary && (
                      <a
                        href={tool.secondary.href}
                        style={{ fontSize: '0.9rem', color: 'var(--c-muted)', textUnderlineOffset: 3 }}
                      >
                        {tool.secondary.label}
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

        </section>

        <section style={{ padding: 'clamp(56px, 8vw, 96px) 24px', borderTop: '1px solid var(--c-line)', textAlign: 'center' }}>
          <h2 className="landing-h2">The start line is closer than you think</h2>
          <p className="landing-lede" style={{ marginBottom: 28 }}>Pick a race that scares you a little. We’ll help with the days in between.</p>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <HeroActions signupOpen={signupOpen} />
          </div>
          <div>
            {/* Easter egg 2: click "run" twice */}
            <p
              style={{
                marginTop: 36,
                fontSize: '0.9rem',
                color: 'var(--c-faint)',
              }}
            >
              Built for runners who{' '}
              <span
                className="egg-word"
                onClick={handleEggWordClick}
                onKeyDown={(e) => e.key === 'Enter' && handleEggWordClick()}
                role="button"
                tabIndex={0}
                style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}
              >
                run
              </span>
              .
            </p>
            {egg2Revealed && (
              <p
                style={{
                  marginTop: 8,
                  fontSize: '0.95rem',
                  color: 'var(--c-accent)',
                  animation: 'fadeIn 0.5s ease',
                }}
              >
                You found the start line. Now go run it.
              </p>
            )}
          </div>
        </section>

      </div>

      {/* Easter egg 1: Konami code */}
      {konamiFired && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--c-scrim)',
            animation: 'fadeIn 0.3s ease',
          }}
          role="dialog"
          aria-live="polite"
        >
          <div
            style={{
              background: 'var(--c-raise)',
              border: '2px solid var(--c-accent)',
              borderRadius: 16,
              padding: '32px 40px',
              textAlign: 'center',
              maxWidth: 320,
              animation: 'konamiCelebrate 0.4s ease',
            }}
          >
            <p style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: '1.75rem', marginBottom: 8 }}>
              You&apos;re ready.
            </p>
            <p style={{ color: 'var(--c-muted)', fontSize: '1rem' }}>Now run.</p>
            <button
              type="button"
              onClick={() => setKonamiFired(false)}
              style={{
                marginTop: 20,
                padding: '10px 24px',
                background: 'var(--c-accent-strong)',
                border: 'none',
                borderRadius: 8,
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
