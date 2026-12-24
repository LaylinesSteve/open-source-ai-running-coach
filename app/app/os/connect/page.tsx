import type { Metadata } from 'next';
import ConnectClient from './ConnectClient';

export const metadata: Metadata = {
  title: 'Connect StreamFit',
  robots: { index: false, follow: false },
  // The address of this page must not go to another site in a Referer header.
  referrer: 'no-referrer',
};

/**
 * The page that the Connect StreamFit bookmark opens. The token values are in the URL fragment,
 * which only the browser has, so the work is in the client component.
 * There is no access check and no redirect here: a redirect can drop the fragment.
 * The API route does the access check, and the client shows a passkey form after a 401.
 */
export default function ConnectPage() {
  return <ConnectClient />;
}
