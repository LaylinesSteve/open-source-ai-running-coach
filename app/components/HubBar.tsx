import type { ReactNode } from 'react';
import HubCurrent from './HubCurrent';
import ThemeToggle from './ThemeToggle';

/** The tabs of the Athlete OS that a tool page can belong to. */
export type HubTab = 'today' | 'plan' | 'trends' | 'log' | 'form' | 'strength' | 'coach' | 'visualize' | 'packing';

/**
 * The sections of the Athlete OS, in the order of its tab row. `always`: every athlete has the section.
 * Visualize is for an athlete with a plan and Packing for an ultra plan, so a tool page shows them only as its own section.
 */
const SECTIONS: { id: HubTab; label: string; always: boolean }[] = [
  { id: 'today', label: 'Today', always: true },
  { id: 'plan', label: 'Plan', always: true },
  { id: 'trends', label: 'Trends', always: true },
  { id: 'log', label: 'Log', always: true },
  { id: 'form', label: 'Form', always: true },
  { id: 'strength', label: 'Strength', always: true },
  { id: 'coach', label: 'Coach', always: true },
  { id: 'visualize', label: 'Visualize', always: false },
  { id: 'packing', label: 'Packing', always: false },
];

const sectionHref = (id: HubTab) => (id === 'today' ? '/app/os' : `/app/os#${id}`);

/**
 * The navigation at the top of every tool page (a plan, the strength tracker, the running form tool, the packing list…).
 * The Athlete OS is the hub: the first row has the way back to it and the light and dark switch, and the second row
 * has the sections of the OS, with the section of this page marked.
 * `tab`: the OS section that the tool belongs to. 'today' is the default for a page with no section of its own (no mark).
 * `children`: more links of the page (for example "Back to plan"), as <a className="hub-link">.
 * `width`: the width of the page column in px, so the bar lines up with the content.
 */
export default function HubBar({ tab = 'today', width, children }: { tab?: HubTab; width?: number; children?: ReactNode }) {
  const current = tab === 'today' ? null : tab;
  // The Strength, Packing and Visualize sections of the OS are links to these tool pages, so from such a page
  // the way back goes to the first screen of the OS.
  const backHref = tab === 'strength' || tab === 'packing' || tab === 'visualize' ? '/app/os' : sectionHref(tab);
  return (
    <nav aria-label="Athlete OS" className="hub-bar" style={width ? ({ ['--hub-width' as string]: `${width}px` } as React.CSSProperties) : undefined}>
      <div className="hub-bar-top">
        <div className="hub-bar-links">
          {/* A plain link: the OS page reads the tab from the address on a full load. */}
          <a href={backHref} className="hub-link">
            <span aria-hidden="true">←&nbsp;</span>Athlete OS
          </a>
          {/* A visitor with no account uses the tools too: the OS asks them to sign in, so the home page has a link of its own. */}
          <a href="/" className="hub-link">
            Home
          </a>
          {children}
        </div>
        <ThemeToggle />
      </div>
      <ul className="hub-sections">
        {SECTIONS.filter((s) => s.always || s.id === current).map((s) => (
          <li key={s.id}>
            <a href={sectionHref(s.id)} className="hub-section" aria-current={s.id === current ? 'page' : undefined}>
              {s.label}
            </a>
          </li>
        ))}
      </ul>
      <HubCurrent />
    </nav>
  );
}
