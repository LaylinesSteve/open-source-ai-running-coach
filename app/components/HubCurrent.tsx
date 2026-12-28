'use client';

import { useEffect } from 'react';

/** The section row of the hub bar scrolls sideways on a narrow screen: this brings the section of the page into view. */
export default function HubCurrent() {
  useEffect(() => {
    const link = document.querySelector<HTMLElement>('.hub-section[aria-current]');
    const row = link?.closest<HTMLElement>('.hub-sections');
    // The row is moved directly, so the page itself never scrolls.
    if (link && row) row.scrollLeft = Math.max(0, link.offsetLeft - row.offsetLeft - (row.clientWidth - link.offsetWidth) / 2);
  }, []);
  return null;
}
