'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

/** The Fitness OS pages are an app view with their own tab bar and their own mode switch, so the site footer is left out there. */
export default function FooterGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === '/app/os' || pathname?.startsWith('/app/os/')) return null;
  return <>{children}</>;
}
