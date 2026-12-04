'use client';

/**
 * App screens, variant a: "One window". The app's pages shown as pictures,
 * in one window whose sidebar is the picker (a/TourWindow): the app's own
 * nav list, six of its pages (each the app's own component on the sample
 * semester), one at a time, playing round once while in view. One label, one statement, one sentence above it; under it, one
 * line on what the page does for the student.
 */
import { LandingSection } from '../../../../kit';
import type { SlotProps } from '../types';
import { TourWindow } from './a/TourWindow';

export function Variant(_props: SlotProps) {
  return (
    <LandingSection
      id="app-tour"
      label="Inside the app"
      statement="One app for the whole semester."
      sentence="Your tutor, library, calendar and grades, one click apart."
      layout="text"
      testid="landing-screens-a"
    >
      <TourWindow />
    </LandingSection>
  );
}
