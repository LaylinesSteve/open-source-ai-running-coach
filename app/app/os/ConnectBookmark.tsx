'use client';

import { useCallback, useEffect, useState } from 'react';
import { gymBookmarkHref } from '@/lib/gym';

/**
 * The "Connect StreamFit" button. The owner drags it to the bookmarks bar, then clicks it on the StreamFit site.
 * Its address is a small script (see gymBookmarkHref in lib/gym.ts). The script sends the token to this app only.
 */
export default function ConnectBookmark() {
  const [href, setHref] = useState<string | null>(null);
  const [clicked, setClicked] = useState(false);

  // The address of this app is known only in the browser, so the button shows after mount.
  useEffect(() => {
    setHref(gymBookmarkHref(window.location.origin));
  }, []);

  // React does not write a javascript: address from JSX, so the attribute is set on the element.
  const attach = useCallback(
    (el: HTMLAnchorElement | null) => {
      if (el && href) el.setAttribute('href', href);
    },
    [href]
  );

  if (!href) return null;
  return (
    <>
      <a
        ref={attach}
        draggable
        title="Drag this button to the bookmarks bar"
        onClick={(e) => {
          // A click here would run the script on this page. The script is for the StreamFit site.
          e.preventDefault();
          setClicked(true);
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          alignSelf: 'flex-start',
          minHeight: 44,
          padding: '0 18px',
          borderRadius: 8,
          border: '1px dashed #737373',
          background: '#262626',
          color: '#f5f5f5',
          fontSize: '0.92rem',
          fontWeight: 600,
          textDecoration: 'none',
          cursor: 'grab',
        }}
      >
        Connect StreamFit
      </a>
      {clicked && (
        <span role="status" style={{ display: 'block', color: '#f59e0b', fontSize: '0.85rem' }}>
          Do not click the button here. Drag it to the bookmarks bar, then click it on the StreamFit site.
        </span>
      )}
    </>
  );
}
