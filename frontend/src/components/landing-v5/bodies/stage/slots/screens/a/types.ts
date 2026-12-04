import type { ReactNode } from 'react';
import type { NavSection } from '@/lib/navFeatures';
import type { TourPage } from '@/lib/landing/slots/screens-a/pages';

/** What each of the tour's two pickers (the wide rail, the phone's chips) is handed. */
export interface PickerProps {
  pages: TourPage[];
  sections: NavSection[];
  index: number;
  /** The tab's id and the page panel's id. */
  tabId: (i: number) => string;
  panelId: string;
  onPick: (i: number) => void;
  /** A press or focus on the picker: the visitor takes the tour over. */
  onTakeOver: () => void;
  /** The progress line for the active tab, or null (not playing, or not this picker). */
  hairline: ReactNode;
}
