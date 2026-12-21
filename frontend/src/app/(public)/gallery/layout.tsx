import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';
import React from 'react';

/** Metadata for /gallery (#616) — the page is `'use client'` for its filter,
 *  so the segment layout owns the title, description and canonical. */
export const metadata: Metadata = pageMetadata({
  title: 'Gallery',
  description:
    'Every screen in Sapling, as it actually looks. One course, one semester, and the same knowledge graph behind all of it.',
  path: '/gallery',
});

export default function GalleryLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
