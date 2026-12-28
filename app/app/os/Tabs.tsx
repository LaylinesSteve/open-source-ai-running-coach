'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { T } from './theme';

/** The tabs, in the order of the row and of the phone menu. */
export const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'plan', label: 'Plan' },
  { id: 'trends', label: 'Trends' },
  { id: 'log', label: 'Log' },
  // The label is short for the tab row. The panel and the phone menu have the full name.
  { id: 'form', label: 'Form', name: 'Running form' },
  { id: 'coach', label: 'Coach' },
  // Only for an athlete who trains for an ultra: the page hides it for every other plan.
  { id: 'packing', label: 'Packing' },
] as const;

const ALL_TABS: readonly { id: TabId; label: string; name?: string }[] = TABS;

/** The tabs without the ones that this athlete does not have. */
export const tabsFor = (hide?: TabId[]) => ALL_TABS.filter((t) => !hide?.includes(t.id));

export type TabId = (typeof TABS)[number]['id'];
/** A tab, or the connections view (it has no tab: the header button or the phone menu opens it). */
export type OsView = TabId | 'connections';

const VIEWS: readonly string[] = [...TABS.map((t) => t.id), 'connections'];

export const tabDomId = (id: TabId) => `os-tab-${id}`;
export const panelDomId = (id: OsView) => `os-panel-${id}`;

function viewOfHash(hash: string): OsView {
  const id = hash.replace(/^#/, '');
  return VIEWS.includes(id) ? (id as OsView) : 'today';
}

/**
 * The view that the URL hash names (#today, #plan, #trends, #log, #form, #coach, #connections).
 * The first render is always "today", the same as on the server. The hash is read after mount.
 * A change of view adds a history entry, so the Back button and a reload keep the view.
 */
export function useHashView(): [OsView, (next: OsView) => void] {
  const [view, setView] = useState<OsView>('today');

  useEffect(() => {
    const read = () => setView(viewOfHash(window.location.hash));
    read();
    window.addEventListener('hashchange', read);
    window.addEventListener('popstate', read);
    return () => {
      window.removeEventListener('hashchange', read);
      window.removeEventListener('popstate', read);
    };
  }, []);

  const go = useCallback((next: OsView) => {
    setView(next);
    const hash = window.location.hash;
    const same = hash === `#${next}` || (!hash && next === 'today');
    if (!same) window.history.pushState(null, '', `#${next}`);
    // A new view starts at its top.
    window.scrollTo(0, 0);
  }, []);

  return [view, go];
}

/**
 * The CSS of the tab row. The shell puts it in its one <style> block.
 * Wider than 720 px: a row under the header. Phone: hidden, PhoneMenu.tsx has the sections.
 */
export const TABS_CSS = `
  .os-tabs { order: 1; width: 100%; max-width: ${T.column}px; margin: 0 auto; padding: 12px 20px 0; }
  .os-tabs-row { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 2px; border-bottom: 1px solid ${T.line}; }
  .os-tab { min-height: 48px; padding: 0; letter-spacing: -0.01em; border: 0; border-top: 3px solid transparent; border-radius: 0; background: transparent; color: ${T.muted}; font-size: 13px; font-weight: 600; cursor: pointer; }
  .os-tab[aria-selected="true"] { border-top-color: ${T.orange}; color: ${T.text}; font-weight: 700; }
  .os-tab:hover { color: ${T.text}; }
  @media (max-width: 720px) {
    .os-tabs { display: none; }
  }
  @media (min-width: 1024px) {
    /* Desktop: the tabs sit at the left, each as wide as its label, with the mark on the line below. */
    .os-tabs { padding-top: 20px; }
    .os-tabs-row { display: flex; gap: 4px; }
    .os-tab { padding: 0 20px; font-size: 15px; letter-spacing: 0; border-top: 0; border-bottom: 3px solid transparent; margin-bottom: -1px; }
    .os-tab[aria-selected="true"] { border-bottom-color: ${T.orange}; }
  }
`;

/** `hide`: tabs that this athlete does not have. */
export default function Tabs({ view, onSelect, hide }: { view: OsView; onSelect: (id: TabId) => void; hide?: TabId[] }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const TABS = tabsFor(hide);
  const active = TABS.findIndex((t) => t.id === view);
  // In the connections view no tab is selected. The first tab then takes the Tab key.
  const reachable = active >= 0 ? active : 0;

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = -1;
    if (e.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    buttons.current[next]?.focus();
    onSelect(TABS[next].id);
  }

  return (
    <div className="os-tabs">
      <div role="tablist" aria-label="Sections" className="os-tabs-row">
        {TABS.map((tab, i) => {
          const on = tab.id === view;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              role="tab"
              id={tabDomId(tab.id)}
              className="os-tab"
              aria-selected={on}
              aria-label={'name' in tab ? tab.name : undefined}
              aria-controls={panelDomId(tab.id)}
              tabIndex={i === reachable ? 0 : -1}
              onClick={() => onSelect(tab.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
