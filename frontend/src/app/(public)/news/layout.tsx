import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';
import React from 'react';

/**
 * Metadata for /news (#616). The segment layout owns the title, description
 * and canonical (the index page was `'use client'` for its search field when
 * this was written; the client part is NewsIndex.tsx now).
 *
 * Each article under /news/[slug] exports its own `generateMetadata`, which
 * overrides this for that route.
 */
export const metadata: Metadata = pageMetadata({
  title: 'News',
  description:
    'The Sapling Journal: releases, the decisions behind them, and what we are learning about learning.',
  path: '/news',
});

export default function NewsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
