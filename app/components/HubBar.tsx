import type { ReactNode } from 'react';
import ThemeToggle from './ThemeToggle';

/** The tabs of the Athlete OS that a tool page can go back to. */
export type HubTab = 'today' | 'plan' | 'trends' | 'log' | 'form' | 'coach' | 'visualize' | 'packing';

/**
 * The bar at the top of every tool page (a plan, the strength tracker, the running form tool, the packing list…).
 * The Athlete OS is the hub: this bar always has the way back to it, at the tab that the tool belongs to,
 * and the light and dark switch.
 * `tab`: the OS tab to open. `children`: more links of the page (for example "Back to plan"), as <a className="hub-link">.
 * `width`: the width of the page column in px, so the bar lines up with the content.
 */
export default function HubBar({ tab = 'today', width, children }: { tab?: HubTab; width?: number; children?: ReactNode }) {
  return (
    <nav aria-label="Athlete OS" className="hub-bar" style={width ? ({ ['--hub-width' as string]: `${width}px` } as React.CSSProperties) : undefined}>
      <div className="hub-bar-links">
        {/* A plain link: the OS page reads the tab from the address on a full load. */}
        <a href={tab === 'today' ? '/app/os' : `/app/os#${tab}`} className="hub-link">
          <span aria-hidden="true">←&nbsp;</span>Athlete OS
        </a>
        {/* A visitor with no account uses the tools too: the OS asks them to sign in, so the home page has a link of its own. */}
        <a href="/" className="hub-link">
          Home
        </a>
        {children}
      </div>
      <ThemeToggle />
    </nav>
  );
}
