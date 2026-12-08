import type { Metadata } from 'next';
import React from 'react';
import { resolveSiteUrl } from '@/lib/deployGuard';
import { GUMMI_BOOT_SCRIPT } from '@/lib/licensedFonts';
import { UserProvider } from '@/context/UserContext';
import { FlagsProvider } from '@/context/FlagsContext';
import { RetentionDueProvider } from '@/context/RetentionDueContext';
import { ToastProvider } from '@/components/ToastProvider';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { StreamedRevealGuard } from '@/components/StreamedRevealGuard';
import { fontVariables } from './fonts';
import './globals.css';


const DESCRIPTION =
  'Upload your syllabus, slides and notes and Sapling maps what you know in each ' +
  'course, with a tutor and quizzes that help you learn the rest yourself.';

export const metadata: Metadata = {
  metadataBase: new URL(resolveSiteUrl(process.env)),
  title: {
    default: 'Sapling — learn through conversation',
    template: '%s · Sapling',
  },
  description: DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    siteName: 'Sapling',
    title: 'Sapling — learn through conversation',
    description: DESCRIPTION,
    url: '/',
    images: [
      { url: '/og.png', width: 1200, height: 630, alt: 'Sapling — learn through conversation' },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Sapling — learn through conversation',
    description: DESCRIPTION,
    images: ['/og.png'],
  },
  icons: {
    icon: '/sapling-icon.svg',
    shortcut: '/sapling-icon.svg',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-accent="sage"
      data-density="compact"
      className={fontVariables}
    >
      <head>
        {/* Before first paint, so a licensed host never flashes Aleo for long. */}
        <script dangerouslySetInnerHTML={{ __html: GUMMI_BOOT_SCRIPT }} />
      </head>
      <body>
        {/* First, above every provider: a server-streamed page is revealed and
            hydrated before any post-hydration update reaches it (lib/streamedReveal.ts). */}
        <StreamedRevealGuard />
        <ErrorBoundary>
          <ToastProvider>
            <UserProvider>
              <FlagsProvider>
                <RetentionDueProvider>{children}</RetentionDueProvider>
              </FlagsProvider>
            </UserProvider>
          </ToastProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
