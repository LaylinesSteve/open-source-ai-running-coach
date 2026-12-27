import { redirect } from 'next/navigation';

/** The homepage is at "/". proxy.ts sends /app there first; this page is the fallback. */
export default function AppIndex() {
  redirect('/');
}
