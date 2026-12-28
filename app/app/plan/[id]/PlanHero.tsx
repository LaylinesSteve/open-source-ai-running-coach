import { getPlanWeek1Monday } from '@/lib/training-week-calendar';

export default function PlanHero({
  athleteName,
  distance,
  raceDate,
  weeks,
  raceUrl,
}: {
  athleteName: string;
  distance: string;
  raceDate: string;
  weeks: number;
  raceUrl?: string;
}) {
  const raceDateObj = new Date(raceDate + 'T12:00:00');
  const raceDateFormatted = raceDateObj.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const startDateObj = getPlanWeek1Monday(raceDate, weeks);
  const startDate = startDateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const endDate = raceDateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  return (
    <header
      style={{
        position: 'relative',
        minHeight: '85vh',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        textAlign: 'center',
        padding: '2rem',
        background: 'radial-gradient(ellipse 80% 50% at 50% 120%, color-mix(in srgb, var(--c-accent) 15%, transparent) 0%, transparent 50%), var(--c-bg)',
      }}
    >
      <style>{`
        @keyframes planHeroScrollBounce {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(6px); }
        }
        .plan-hero-scroll-hint {
          display: inline-flex;
          flex-direction: column;
          align-items: center;
          gap: 0.5rem;
          color: var(--c-faint);
          font-size: 0.7rem;
          letter-spacing: 0.2em;
          text-transform: uppercase;
          text-decoration: none;
          animation: planHeroScrollBounce 2s ease-in-out infinite;
          transition: color 0.2s;
        }
        .plan-hero-scroll-hint:hover {
          color: var(--c-accent);
        }
        .plan-hero-scroll-hint::after {
          content: '';
          width: 1px;
          height: 40px;
          background: linear-gradient(to bottom, var(--c-faint), transparent);
        }
      `}</style>
      <h1
        style={{
          fontFamily: '"Bebas Neue", sans-serif',
          fontSize: 'clamp(3rem, 12vw, 8rem)',
          lineHeight: 0.95,
          marginBottom: '0.5rem',
          letterSpacing: '0.02em',
        }}
      >
        {distance}
      </h1>
      <p
        style={{
          fontSize: 'clamp(1rem, 2.5vw, 1.25rem)',
          color: 'var(--c-faint)',
          letterSpacing: '0.2em',
          textTransform: 'uppercase',
          marginBottom: '1rem',
        }}
      >
        {athleteName || 'Trail'}
      </p>
      <p
        style={{
          fontSize: 'clamp(1.5rem, 5vw, 2.5rem)',
          color: 'var(--c-accent)',
          fontFamily: '"Bebas Neue", sans-serif',
          letterSpacing: '0.02em',
        }}
      >
        {raceDateFormatted}
      </p>
      <p
        style={{
          marginTop: '2rem',
          padding: '0.5rem 1rem',
          border: '1px solid var(--c-line)',
          fontSize: '0.75rem',
          letterSpacing: '0.15em',
          textTransform: 'uppercase',
          color: 'var(--c-faint)',
        }}
      >
        {weeks} Week{weeks === 1 ? '' : 's'} · {startDate} → {endDate}
      </p>
      {raceUrl && (
        <a
          href={raceUrl}
          target="_blank"
          rel="noopener"
          style={{ color: 'var(--c-accent)', fontSize: '0.85rem', marginTop: '1rem' }}
        >
          Race info
        </a>
      )}
      <a href="#progress" className="plan-hero-scroll-hint" aria-label="Scroll to plan" style={{ marginTop: '2rem' }}>
        Scroll
      </a>
    </header>
  );
}
