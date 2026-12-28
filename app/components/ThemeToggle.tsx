'use client';

/** The key of the choice in localStorage. The 3D course page (public/course/index.html) reads the same key. */
export const THEME_KEY = 'orc-theme';

/**
 * Sets <html data-theme> before the first paint: the saved choice, else the setting of the device.
 * app/layout.tsx puts this text in a <script> in the <head>.
 */
export const THEME_SCRIPT = `(function(){var t;try{t=localStorage.getItem('${THEME_KEY}')}catch(e){}if(t!=='light'&&t!=='dark'){try{t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}catch(e){t='dark'}}document.documentElement.setAttribute('data-theme',t)})()`;

/** The bar of the browser (and of the installed app) takes the ground of the mode in use, not of the device setting. */
export function syncThemeColor() {
  const color = document.documentElement.getAttribute('data-theme') === 'light' ? '#FFFFFF' : '#0A0A0A';
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', color));
}

const Sun = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);
const Moon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
  </svg>
);

/**
 * The switch between the light and the dark mode. It changes every screen: the choice is kept on this device.
 * The button shows the mode that a press gives. The two labels are in the HTML, and CSS shows the right one
 * (app/globals.css), so the button is right before React starts and it holds no state.
 */
export default function ThemeToggle({ className }: { className?: string }) {
  function flip() {
    const root = document.documentElement;
    const next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    root.setAttribute('data-theme', next);
    syncThemeColor();
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      // Storage is off: the choice holds for this page only.
    }
  }

  return (
    <button type="button" className={`theme-toggle${className ? ` ${className}` : ''}`} onClick={flip}>
      {/* Shown in the light mode. */}
      <span data-for="light">
        <Moon />
        Dark mode
      </span>
      {/* Shown in the dark mode. */}
      <span data-for="dark">
        <Sun />
        Light mode
      </span>
    </button>
  );
}
