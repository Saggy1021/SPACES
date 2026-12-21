import type { Metadata, Viewport } from 'next';
import { Instrument_Sans, Red_Hat_Mono, Wix_Madefor_Display } from 'next/font/google';
import './globals.css';

const wixMadefor = Wix_Madefor_Display({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-wix',
  display: 'swap',
});

const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-instrument',
  display: 'swap',
});

const redHatMono = Red_Hat_Mono({
  subsets: ['latin'],
  weight: ['500', '600'],
  variable: '--font-redhat',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Spaces · Your personal organiser',
  description: 'Private personal and shared spaces for everyday life.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon-192.png', apple: '/icon-192.png' },
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'Spaces' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#050506',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${wixMadefor.variable} ${instrumentSans.variable} ${redHatMono.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
