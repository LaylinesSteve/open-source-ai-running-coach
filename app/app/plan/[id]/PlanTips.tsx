import type { PlanTip } from '@/lib/ai-plan';
import { getDefaultTips } from '@/lib/default-tips';
import { tipLink } from '@/lib/tip-links';

export default function PlanTips({
  tips,
  distance,
}: {
  tips?: PlanTip[] | null;
  distance: string;
}) {
  const list = (tips && tips.length > 0 ? tips : getDefaultTips(distance)).slice(0, 6);
  if (list.length === 0) return null;

  return (
    <section
      style={{
        maxWidth: 1100,
        margin: '0 auto',
        padding: '4rem 1.5rem',
        background: 'var(--c-bg)',
      }}
    >
      <p
        style={{
          fontSize: '0.7rem',
          letterSpacing: '0.25em',
          textTransform: 'uppercase',
          color: 'var(--c-accent)',
          marginBottom: '0.5rem',
        }}
      >
        For you
      </p>
      <h2
        style={{
          fontFamily: '"Bebas Neue", sans-serif',
          fontSize: 'clamp(2rem, 5vw, 3rem)',
          letterSpacing: '0.02em',
          marginBottom: '2rem',
        }}
      >
        Tips
      </h2>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
          gap: '1rem',
        }}
      >
        {list.map((tip, i) => {
          const url = tipLink(tip);
          return (
          <div
            key={i}
            style={{
              background: 'var(--c-card)',
              border: '1px solid var(--c-line)',
              borderRadius: 8,
              padding: '1.25rem',
              fontSize: '0.9rem',
              color: 'var(--c-muted)',
            }}
          >
            <strong style={{ color: 'var(--c-text)', display: 'block', marginBottom: '0.35rem', fontSize: '0.85rem' }}>
              {tip.title}
            </strong>
            <span>{tip.description}</span>
            {url && (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: 'block', marginTop: '0.5rem', color: 'var(--c-accent)', fontSize: '0.8rem', textDecoration: 'none' }}
              >
                Learn more →
              </a>
            )}
          </div>
          );
        })}
      </div>
    </section>
  );
}
