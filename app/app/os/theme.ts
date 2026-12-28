/**
 * The theme of the Fitness OS pages: the app's own orange and green, on white in the light mode and on black in the dark mode.
 * Every /app/os component takes its colors, fonts and sizes from here. No component writes a hex value of its own.
 * A color here is a CSS variable of app/globals.css, which has the value of each mode. So a color works in a style,
 * in an SVG attribute and in a CSS string, but not in a canvas and not with a suffix for the alpha (`${T.orange}33`).
 *
 * Color has one meaning each: orange is "run" or "take care", green is "done" or "good".
 * The bright orange and green are for fills (buttons, bars, dots, borders). They are too light for
 * small text on white, so small text uses the dark shade of each.
 */
export const T = {
  // Grounds and lines
  bg: 'var(--c-bg)',
  /** A quiet fill for a nested block, a chip or a pressed state. */
  subtle: 'var(--c-raise)',
  line: 'var(--c-line)',
  /** The border of a control (a secondary button, a checkbox ring). */
  lineStrong: 'var(--c-line-strong)',
  /** The border of a text field. It has no text of its own to show where it is, so the border is 4.7:1 on white. */
  lineField: 'var(--c-line-field)',

  // Text. All three pass 4.5:1 on white.
  text: 'var(--c-text)',
  muted: 'var(--c-muted)',
  /** Only for text of 18 px or more, or a decorative label next to a value. */
  faint: 'var(--c-faint)',

  // Orange: run, today, "take care"
  orange: 'var(--c-orange)',
  /** An orange that white text can sit on (the primary button). 4.5:1 with white. */
  orangeStrong: 'var(--c-accent-strong)',
  orangeText: 'var(--c-accent-text)',
  orangeTint: 'var(--c-accent-tint)',

  // Green: done, good
  green: 'var(--c-green)',
  /** A green that white text can sit on (a primary "yes" button). */
  greenStrong: 'var(--c-good-strong)',
  greenText: 'var(--c-good-text)',
  greenTint: 'var(--c-good-tint)',
  greenLine: 'var(--c-good-line)',

  // Red: a red recovery day and errors only
  red: 'var(--c-red)',
  redText: 'var(--c-bad-text)',
  redTint: 'var(--c-bad-tint)',

  /** A third series in a chart (strength). Not for text. */
  ink: 'var(--c-ink)',
  /** A quiet chart line (fatigue) and the "no data" fill. Not for text. */
  grey: 'var(--c-grey)',

  // Type
  display: '"Bebas Neue", sans-serif',
  body: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
  nums: 'lining-nums tabular-nums',

  // Shape
  radius: 16,
  radiusSm: 10,
  /** The smallest height of a tap target. */
  tap: 46,
  /** The width of the page column on a large screen. */
  column: 560,
  /** The width of the page on a desktop screen (two columns). */
  wide: 1120,
  /** The width of one reading column on a desktop screen (Log, Coach, Connections). */
  reading: 760,
} as const;

/**
 * Chart colors by kind of session. Run is orange and gym is green, as in the legend of every chart.
 * "Other" is always an outline, not a fill, so it differs from the three filled kinds by more than its color.
 */
export const SERIES_COLOR = {
  run: T.orange,
  gym: T.green,
  strength: T.ink,
  other: T.muted,
} as const;

/** The three recovery levels plus "no data", as text color, fill color and tint. */
export const LEVEL_COLOR = {
  green: { text: T.greenText, fill: T.green, tint: T.greenTint },
  amber: { text: T.orangeText, fill: T.orange, tint: T.orangeTint },
  red: { text: T.redText, fill: T.red, tint: T.redTint },
  unknown: { text: T.muted, fill: T.grey, tint: T.subtle },
} as const;

/** A card: white, a thin grey border, no shadow. */
export const card = {
  background: T.bg,
  border: `1px solid ${T.line}`,
  borderRadius: T.radius,
  padding: 18,
} as const;

/** A card title: "TODAY'S NOTES". */
export const cardTitle = {
  margin: 0,
  fontFamily: T.display,
  fontSize: 24,
  fontWeight: 400,
  letterSpacing: '0.03em',
  lineHeight: 1.1,
  color: T.text,
} as const;

/** A small label over a value: "RUN", "GYM, OPTIONAL". */
export const eyebrow = {
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  color: T.muted,
} as const;

/** The main action of a screen (Sync). */
export const buttonPrimary = {
  minHeight: T.tap,
  padding: '0 20px',
  borderRadius: T.radiusSm,
  border: 0,
  background: T.orangeStrong,
  color: '#FFFFFF',
  fontSize: 15,
  fontWeight: 700,
  cursor: 'pointer',
} as const;

/** A "yes" action (I'm going, Connect this account). */
export const buttonGood = { ...buttonPrimary, background: T.greenStrong } as const;

/** Every other action. */
export const buttonSecondary = {
  ...buttonPrimary,
  background: T.bg,
  color: T.text,
  border: `1px solid ${T.lineStrong}`,
} as const;
