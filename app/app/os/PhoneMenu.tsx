'use client';

import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type RefObject } from 'react';
import Link from 'next/link';
import ThemeToggle from '@/app/components/ThemeToggle';
import { tabsFor, type OsView, type TabId, type TabLinks } from './Tabs';
import { T } from './theme';

/** The height of the bar. The page keeps the same space free at its top when it scrolls to an element. */
const BAR = 56;
const PANEL_ID = 'os-menu';

/**
 * The CSS of the phone bar and its menu. The shell puts it in its one <style> block.
 * Up to 720 px wide: the bar stays at the top of the screen, and the tab row and the header links are hidden.
 * Wider: the bar is hidden.
 */
export const PHONE_MENU_CSS = `
  .os-bar, .os-phone-only { display: none; }
  @media (max-width: 720px) {
    .os-bar { display: block; order: 0; position: sticky; top: 0; z-index: 20; }
    .os-phone-only { display: inline; }
    .os-wide-only { display: none !important; }
    .os-bar-row { position: relative; z-index: 1; display: flex; align-items: center; justify-content: space-between; height: ${BAR}px; padding: 0 10px 0 20px; background: ${T.bg}; border-bottom: 1px solid ${T.line}; }
    .os-menu-button { display: flex; align-items: center; justify-content: center; width: 48px; height: 48px; padding: 0; border: 0; border-radius: ${T.radiusSm}px; background: transparent; color: ${T.text}; cursor: pointer; }
    .os-menu-backdrop { position: fixed; inset: 0; background: var(--c-scrim); }
    .os-menu { position: absolute; z-index: 1; top: 100%; left: 0; right: 0; max-height: calc(100vh - ${BAR}px); max-height: calc(100dvh - ${BAR}px); overflow-y: auto; overscroll-behavior: contain; padding: 8px 12px 14px; background: ${T.bg}; border-bottom: 1px solid ${T.line}; }
    .os-menu ul { list-style: none; margin: 0; padding: 0; }
    .os-menu ul + ul { margin-top: 8px; padding-top: 8px; border-top: 1px solid ${T.line}; }
    .os-menu-item { display: flex; align-items: center; width: 100%; min-height: 48px; padding: 0 12px; border: 0; border-left: 3px solid transparent; border-radius: 0; background: transparent; color: ${T.text}; font-size: 17px; font-weight: 600; text-align: left; text-decoration: none; cursor: pointer; }
    .os-menu-item[aria-current="page"] { border-left-color: ${T.orange}; background: ${T.orangeTint}; color: ${T.orangeText}; font-weight: 700; }
    .os-menu ul + ul .os-menu-item:not([aria-current]) { color: ${T.muted}; font-size: 15px; }
    /* The bar covers the top of the screen, so the browser keeps a focused or scrolled-to element below it. */
    html:has(.os-shell) { scroll-padding-top: ${BAR + 12}px; }
  }
`;

/** The menu of the Athlete OS on a phone. `hide`: tabs that this athlete does not have. `links`: tabs that open a tool page. */
export default function PhoneMenu({
  view,
  onSelect,
  onConnections,
  hide,
  links,
  buttonRef,
}: {
  view: OsView;
  onSelect: (id: TabId) => void;
  onConnections: () => void;
  hide?: TabId[];
  links?: TabLinks;
  buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLDivElement>(null);

  // The Back button of the phone changes the view under an open menu: the menu then closes.
  useEffect(() => setOpen(false), [view]);

  function choose(id: TabId) {
    setOpen(false);
    // The chosen item goes away with the menu, so the keyboard focus returns to the menu button.
    buttonRef.current?.focus();
    onSelect(id);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return;
    setOpen(false);
    buttonRef.current?.focus();
  }

  function onBlur(e: FocusEvent) {
    // The Tab key left the menu. A tap gives no new focus target in some browsers: the menu then stays.
    if (e.relatedTarget && !bar.current?.contains(e.relatedTarget as Node)) setOpen(false);
  }

  return (
    <div ref={bar} className="os-bar" onKeyDown={onKeyDown} onBlur={onBlur}>
      {open && <div className="os-menu-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />}
      <div className="os-bar-row">
        <span style={{ fontFamily: T.display, fontSize: 22, letterSpacing: '0.08em', color: T.orangeText }}>ATHLETE OS</span>
        <button
          ref={buttonRef}
          type="button"
          className="os-menu-button"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          aria-controls={open ? PANEL_ID : undefined}
          onClick={() => setOpen((was) => !was)}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden="true">
            <path d={open ? 'M6 6l12 12M18 6L6 18' : 'M4 7h16M4 12h16M4 17h16'} />
          </svg>
        </button>
      </div>
      {open && (
        <nav id={PANEL_ID} className="os-menu" aria-label="Sections">
          <ul>
            {tabsFor(hide).map((tab) => (
              <li key={tab.id}>
                {links?.[tab.id] ? (
                  <a href={links[tab.id]} className="os-menu-item" onClick={() => setOpen(false)}>
                    {tab.name ?? tab.label}
                  </a>
                ) : (
                  <button type="button" className="os-menu-item" aria-current={tab.id === view ? 'page' : undefined} onClick={() => choose(tab.id)}>
                    {tab.name ?? tab.label}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <ul>
            <li>
              <button
                type="button"
                className="os-menu-item"
                aria-current={view === 'connections' ? 'page' : undefined}
                onClick={() => {
                  setOpen(false);
                  onConnections();
                }}
              >
                Connections
              </button>
            </li>
            <li>
              <Link href="/" className="os-menu-item">
                Home page
              </Link>
            </li>
            <li style={{ padding: '8px 12px 0' }}>
              <ThemeToggle />
            </li>
          </ul>
        </nav>
      )}
    </div>
  );
}
