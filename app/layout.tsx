import type { Metadata } from 'next';
import Footer from '@/app/components/Footer';
import FooterGate from '@/app/components/FooterGate';
import { THEME_SCRIPT } from '@/app/components/ThemeToggle';
import './globals.css';

const baseUrl =
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000');

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl),
  title: {
    default: 'Open Running Coach | Ultramarathon training',
    template: '%s | Open Running Coach',
  },
  description:
    'Free, open source training for ultra runners. Athlete OS turns your Strava runs into one clear page each day, with ultra plans, 3D race courses and packing lists.',
  openGraph: {
    title: 'Open Running Coach | Ultramarathon training',
    description:
      'Your Strava runs, turned into one clear page each day. Free, open source training for ultra runners.',
    url: baseUrl,
    siteName: 'Open Running Coach',
    images: [{ url: '/meta-image.png', width: 1200, height: 630, alt: 'Open Running Coach' }],
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Open Running Coach | Ultramarathon training',
    description: 'Your Strava runs, turned into one clear page each day. Free, open source training for ultra runners.',
    images: ['/meta-image.png'],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // The script sets data-theme before the first paint, so the server HTML and the page differ in that one attribute.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Syne:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
      </head>
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
        <main style={{ flex: 1 }}>{children}</main>
        <FooterGate>
          <Footer />
        </FooterGate>
      </body>
    </html>
  );
}
