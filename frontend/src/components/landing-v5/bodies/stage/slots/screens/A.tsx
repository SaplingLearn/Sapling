'use client';

/**
 * App screens, variant a: "One window". The app's pages shown as pictures,
 * in one window whose sidebar is the picker (a/TourWindow): the app's own
 * nav list, eight of its pages (real screenshots cropped to the page, the
 * calendar live on fixture data), one at a time, playing through once while
 * in view. One label, one statement, one sentence above it; under it, one
 * line on what the page does for the student.
 */
import { LandingSection } from '../../../../kit';
import type { SlotProps } from '../types';
import { TourWindow } from './a/TourWindow';

export function Variant(_props: SlotProps) {
  return (
    <LandingSection
      id="app-tour"
      label="The whole app"
      statement="One app for the whole semester."
      sentence="The tutor sits in one sidebar with your library, calendar, notes and grades."
      layout="text"
      testid="landing-screens-a"
    >
      <TourWindow />
    </LandingSection>
  );
}
