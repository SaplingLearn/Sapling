import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';
import React from 'react';

/**
 * Metadata for /faq (#616).
 *
 * The page itself is `'use client'` (one question open at a time), and a
 * client component cannot export `metadata`, so the segment layout carries it
 * — otherwise the route inherits the root's title and its canonical `/`, and
 * the crawler folds /faq into the home page as a duplicate.
 */
export const metadata: Metadata = pageMetadata({
  title: 'FAQ',
  description:
    'The questions students actually ask about Sapling, answered straight — including the uncomfortable ones.',
  path: '/faq',
});

export default function FaqLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
