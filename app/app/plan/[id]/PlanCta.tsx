import Link from 'next/link';

/** Invites people who view a plan (often a shared link) to make their own. */
export default function PlanCta() {
  return (
    <section
      aria-labelledby="plan-cta-title"
      style={{
        textAlign: 'center',
        padding: '4rem 1.5rem',
        background: 'linear-gradient(180deg, var(--c-bg) 0%, var(--c-card) 100%)',
        borderTop: '1px solid var(--c-line)',
      }}
    >
      <p
        style={{
          fontSize: '0.7rem',
          letterSpacing: '0.2em',
          textTransform: 'uppercase',
          color: 'var(--c-accent)',
          marginBottom: '0.75rem',
        }}
      >
        Your race. Your plan.
      </p>
      <h2
        id="plan-cta-title"
        style={{
          fontFamily: "'Bebas Neue', sans-serif",
          fontWeight: 400,
          letterSpacing: '0.02em',
          fontSize: 'clamp(2rem, 6vw, 3rem)',
          color: 'var(--c-text)',
          marginBottom: '0.75rem',
          lineHeight: 1.05,
        }}
      >
        Got a race on the calendar?
      </h2>
      <p style={{ color: 'var(--c-muted)', fontSize: '0.95rem', maxWidth: 460, margin: '0 auto 1.75rem' }}>
        Get a training plan built around your race date, your goal and the running you already do. It’s free and open
        source.
      </p>
      <Link
        href="/app/form"
        className="plan-cta-button"
        style={{
          display: 'inline-block',
          padding: '13px 22px',
          fontSize: '0.95rem',
          fontWeight: 600,
          color: '#fff',
          background: 'var(--c-accent-strong)',
          borderRadius: 8,
          textDecoration: 'none',
        }}
      >
        Create your own free plan
      </Link>
      <style>{`
        .plan-cta-button { transition: transform 0.2s ease, box-shadow 0.2s ease; }
        .plan-cta-button:hover { transform: translateY(-2px); box-shadow: 0 12px 28px rgba(232, 93, 4, 0.35); }
        .plan-cta-button:active { transform: translateY(0); }
      `}</style>
    </section>
  );
}
