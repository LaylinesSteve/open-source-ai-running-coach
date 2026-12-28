import type { CSSProperties } from 'react';

/** One frame of a video form check, with the lines that the check draws. */
export default function FormCheckImage({ style, loading }: { style?: CSSProperties; loading?: 'lazy' }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/form/card.jpg"
      alt="A video form check of a runner on a treadmill, seen from the side. Orange lines trace the torso, legs and feet, and a dashed white line runs straight down through the hips to show how far ahead the front foot lands."
      width={1120}
      height={714}
      loading={loading}
      style={{
        display: 'block',
        width: '100%',
        height: 'auto',
        aspectRatio: '1120 / 714',
        objectFit: 'cover',
        background: 'var(--c-card)',
        ...style,
      }}
    />
  );
}
