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
  // Not a panel: the page gives it the address of the athlete's strength page, and the tab is a link to it.
  { id: 'strength', label: 'Strength' },
  { id: 'coach', label: 'Coach' },
  // The 3D course of the race. Only with a plan: the page hides it for an athlete with no plan.
  { id: 'visualize', label: 'Visualize', name: 'Visualize your race' },
  // Only for an athlete who trains for an ultra: the page hides it for every other plan. Not a panel: a link to the packing tool.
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
 * The view that the URL hash names (#today, #plan, #trends, #log, #form, #strength, #coach, #visualize, #connections).
 * The first render is always "today", the same as on the server. The hash is read after mount.
 * A change of view adds a history entry, so the Back button and a reload keep the view.
 * `version`: the page data. It changes when the page data is read again.
 */
export function useHashView(version?: unknown): [OsView, (next: OsView) => void] {
  const [view, setView] = useState<OsView>('today');
  // The view that the address must name. null before the first read of the hash.
  const shown = useRef<OsView | null>(null);

  useEffect(() => {
    const read = () => {
      const next = viewOfHash(window.location.hash);
      shown.current = next;
      setView(next);
    };
    read();
    // In the capture phase, so this hook has the new view before the router draws the page again.
    window.addEventListener('hashchange', read, true);
    window.addEventListener('popstate', read, true);
    return () => {
      window.removeEventListener('hashchange', read, true);
      window.removeEventListener('popstate', read, true);
    };
  }, []);

  // A refresh of the page data (router.refresh) writes the address without the hash. The hash then goes back,
  // so a reload and a shared link keep the view. Only a change of the page data starts this: the Back button
  // changes the hash before this hook reads it, and it must not be written over.
  useEffect(() => {
    const want = shown.current;
    if (!want || viewOfHash(window.location.hash) === want) return;
    window.history.replaceState(window.history.state, '', `#${want}`);
  }, [version]);

  const go = useCallback((next: OsView) => {
    shown.current = next;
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
  /* Each tab is as wide as its label plus an equal share of the free space, so a long label does not touch the next one. */
  .os-tabs-row { display: flex; gap: 2px; border-bottom: 1px solid ${T.line}; }
  .os-tab { flex: 1 1 auto; min-width: 0; min-height: 48px; padding: 0 4px; white-space: nowrap; letter-spacing: -0.01em; border: 0; border-top: 3px solid transparent; border-radius: 0; background: transparent; color: ${T.muted}; font-size: 13px; font-weight: 600; cursor: pointer; }
  .os-tab[aria-selected="true"] { border-top-color: ${T.orange}; color: ${T.text}; font-weight: 700; }
  .os-tab:hover { color: ${T.text}; }
  /* A tab that is a link to a tool page. */
  a.os-tab { display: flex; align-items: center; justify-content: center; text-decoration: none; }
  @media (max-width: 720px) {
    .os-tabs { display: none; }
  }
  @media (min-width: 1024px) {
    /* Desktop: the tabs sit at the left, each as wide as its label, with the mark on the line below. */
    .os-tabs { padding-top: 20px; }
    .os-tabs-row { display: flex; gap: 4px; }
    .os-tab { flex: 0 0 auto; padding: 0 20px; font-size: 15px; letter-spacing: 0; border-top: 0; border-bottom: 3px solid transparent; margin-bottom: -1px; }
    .os-tab[aria-selected="true"] { border-bottom-color: ${T.orange}; }
  }
`;

/** A tab that is a link to a tool page in place of a panel, by tab id. */
export type TabLinks = Partial<Record<TabId, string>>;

/** `hide`: tabs that this athlete does not have. `links`: tabs that open a tool page. */
export default function Tabs({ view, onSelect, hide, links }: { view: OsView; onSelect: (id: TabId) => void; hide?: TabId[]; links?: TabLinks }) {
  const buttons = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});
  const TABS = tabsFor(hide);
  // The arrow keys move between the tabs with a panel. A link is in the Tab key order, as every link is.
  const panels = TABS.filter((t) => !links?.[t.id]);
  const active = panels.findIndex((t) => t.id === view);
  // In the connections view no tab is selected. The first tab then takes the Tab key.
  const reachable = panels[active >= 0 ? active : 0]?.id;

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, id: TabId) {
    const index = panels.findIndex((t) => t.id === id);
    let next = -1;
    if (e.key === 'ArrowRight') next = (index + 1) % panels.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + panels.length) % panels.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = panels.length - 1;
    if (next < 0) return;
    e.preventDefault();
    buttons.current[panels[next].id]?.focus();
    onSelect(panels[next].id);
  }

  return (
    <div className="os-tabs">
      <div role="tablist" aria-label="Sections" className="os-tabs-row">
        {TABS.map((tab) => {
          const href = links?.[tab.id];
          if (href) {
            return (
              <a key={tab.id} href={href} className="os-tab">
                {tab.label}
              </a>
            );
          }
          const on = tab.id === view;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                buttons.current[tab.id] = el;
              }}
              type="button"
              role="tab"
              id={tabDomId(tab.id)}
              className="os-tab"
              aria-selected={on}
              aria-label={'name' in tab ? tab.name : undefined}
              aria-controls={panelDomId(tab.id)}
              tabIndex={tab.id === reachable ? 0 : -1}
              onClick={() => onSelect(tab.id)}
              onKeyDown={(e) => onKeyDown(e, tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
