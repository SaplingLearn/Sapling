import type { Metadata } from 'next';
import React from 'react';
import { resolveSiteUrl } from '@/lib/deployGuard';
import { OG_IMAGE, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, TITLE_SUFFIX } from '@/lib/seo';
import { GUMMI_BOOT_SCRIPT } from '@/lib/licensedFonts';
import { UserProvider } from '@/context/UserContext';
import { FlagsProvider } from '@/context/FlagsContext';
import { RetentionDueProvider } from '@/context/RetentionDueContext';
import { ToastProvider } from '@/components/ToastProvider';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { StreamedRevealGuard } from '@/components/StreamedRevealGuard';
import { fontVariables } from './fonts';
import './globals.css';


export const metadata: Metadata = {
  metadataBase: new URL(resolveSiteUrl(process.env)),
  title: {
    default: SITE_TITLE,
    template: `%s${TITLE_SUFFIX}`,
  },
  description: SITE_DESCRIPTION,
  alternates: { canonical: '/' },
  // The home page's cards. Next merges metadata shallowly, so a route that
  // sets only its title would inherit this whole object, `url: '/'` included:
  // every public route states its own through lib/seo.ts `pageMetadata`.
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: '/',
    images: [OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE.url],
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
