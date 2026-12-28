type Props = {
  /** Height in pixels. The width follows. */
  height?: number;
  /** Colour of "RUNNING COACH". The default follows the light or dark mode. */
  textColor?: string;
  /** Show the mark without the name. */
  markOnly?: boolean;
};

/** The Open Running Coach logo. The same drawing is in public/brand as SVG files. */
export default function Logo({ height = 40, textColor = 'var(--c-text)', markOnly = false }: Props) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={markOnly ? '0 0 100 100' : '0 0 620 100'}
      height={height}
      role="img"
      aria-label="Open Running Coach"
      style={{ display: 'block', maxWidth: '100%' }}
    >
      <path
        d="M81.95 38.37 A34 34 0 1 1 61.63 18.05"
        fill="none"
        stroke="#e85d04"
        strokeWidth={12}
        strokeLinecap="round"
      />
      <circle cx={81.5} cy={18.5} r={7} fill="#e85d04" />
      {!markOnly && (
        <text
          x={118}
          y={73}
          fontFamily="'Bebas Neue','Arial Narrow','Helvetica Neue',Arial,sans-serif"
          fontSize={68}
          letterSpacing={2}
        >
          <tspan fill="#e85d04">OPEN</tspan>
          <tspan fill={textColor}> RUNNING COACH</tspan>
        </text>
      )}
    </svg>
  );
}
