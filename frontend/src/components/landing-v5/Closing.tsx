'use client';

/**
 * The landing's footer: the wordmark, the companion pages and the legal
 * links, on the sections' wrap. (The page's call to action is the stage's
 * own: bodies/stage/tail/StageClosing.)
 */

import Link from 'next/link';
import { SaplingWordmark } from '@/components/SaplingWordmark';
import { cn } from '@/lib/cn';
import { WRAP } from './kit/typography';

const FOOTER_LINKS = [
  // About also carries the team; /team was folded into it and the route
  // deleted. See COMPANION_NAV in components/companion/CompanionShell.tsx.
  { label: 'About', href: '/about' },
  { label: 'Wiki', href: '/wiki' },
  { label: 'Gallery', href: '/gallery' },
  { label: 'News', href: '/news' },
  { label: 'FAQ', href: '/faq' },
];

/** The footer stands on the sections' wrap (kit/typography WRAP: 1400 px
 *  with the nav's gutter), so its left edge is the sections' left edge. */
export function SiteFooter() {
  return (
    <footer className="border-t border-t-[rgba(25,31,19,0.08)] pt-12 pb-11 max-sm:pt-9 max-sm:pb-10 relative z-1">
      <div className={cn(WRAP, 'ld-footer-row my-0 flex items-center justify-between gap-6 flex-wrap')}>
        <div className="flex items-center gap-2">
          <SaplingWordmark width={64} />
          <span className="text-[13.5px] font-light tracking-[0.02em] text-moss-500">© 2026</span>
        </div>
        <div className="ld-footer-links flex gap-6 flex-wrap">
          {FOOTER_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="ld-navlink text-moss-500 text-[13.5px] [transition:color_300ms]">{l.label}</Link>
          ))}
          <a href="https://github.com/SaplingLearn/Sapling" target="_blank" rel="noopener noreferrer" className="ld-navlink text-moss-500 text-[13.5px] [transition:color_300ms]">GitHub</a>
          <a href="https://ko-fi.com/saplinglearn" target="_blank" rel="noopener noreferrer" className="ld-navlink text-moss-500 text-[13.5px] [transition:color_300ms]">Support us</a>
          <Link href="/terms" className="ld-navlink text-moss-500 text-[13.5px] [transition:color_300ms]">Terms of Service</Link>
          <Link href="/privacy" className="ld-navlink text-moss-500 text-[13.5px] [transition:color_300ms]">Privacy Policy</Link>
        </div>
      </div>
    </footer>
  );
}
