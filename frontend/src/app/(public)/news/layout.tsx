import type { Metadata } from 'next';
import React from 'react';

/**
 * Metadata for /news (#616) — the index page is `'use client'` for its search
 * field, so the segment layout owns the title, description and canonical.
 *
 * Each article under /news/[slug] exports its own `generateMetadata`, which
 * overrides this for that route.
 */
export const metadata: Metadata = {
  title: 'News',
  description:
    'The Sapling Journal: releases, the decisions behind them, and what we are learning about learning.',
  alternates: { canonical: '/news' },
};

export default function NewsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
