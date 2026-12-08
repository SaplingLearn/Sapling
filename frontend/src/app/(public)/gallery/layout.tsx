import type { Metadata } from 'next';
import React from 'react';

/** Metadata for /gallery (#616) — the page is `'use client'` for its filter,
 *  so the segment layout owns the title, description and canonical. */
export const metadata: Metadata = {
  title: 'Gallery',
  description:
    'Every screen in Sapling, as it actually looks. One course, one semester, and the same knowledge graph behind all of it.',
  alternates: { canonical: '/gallery' },
};

export default function GalleryLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
