import Link from 'next/link';
import Logo from './Logo';
import ThemeToggle from './ThemeToggle';

export default function Footer() {
  const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
  const year = new Date().getFullYear();

  return (
    <footer
      style={{
        marginTop: 'auto',
        padding: '2rem 1.5rem',
        background: 'var(--c-bg)',
        borderTop: '1px solid var(--c-line)',
        color: 'var(--c-faint)',
        fontSize: '0.8rem',
        textAlign: 'center',
        lineHeight: 1.6,
      }}
    >
      <Link
        href="/"
        aria-label="Open Running Coach home"
        style={{ display: 'inline-block', marginBottom: '1rem' }}
      >
        <Logo height={28} />
      </Link>
      <p style={{ marginBottom: '0.5rem', fontStyle: 'italic' }}>
        Consult your physician before starting any training plan or exercise program.
      </p>
      <p style={{ marginBottom: '0.25rem' }}>© {year} Open Running Coach</p>
      <p>
        {contactEmail ? (
          <>
            Contact us with feedback at{' '}
            <a
              href={`mailto:${contactEmail}`}
              style={{ color: 'var(--c-accent)', textDecoration: 'none' }}
            >
              {contactEmail}
            </a>
          </>
        ) : (
          <>
            Feedback? Open an issue in the project repository.
          </>
        )}
      </p>
      <div style={{ marginTop: '1rem', display: 'flex', justifyContent: 'center' }}>
        <ThemeToggle />
      </div>
    </footer>
  );
}
