// Contact email for the contribute popup (public/contribute.js).
// Static pages cannot read env vars, so they ask this route.
export const dynamic = 'force-static';

export function GET() {
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || '';
  return Response.json({ email });
}
