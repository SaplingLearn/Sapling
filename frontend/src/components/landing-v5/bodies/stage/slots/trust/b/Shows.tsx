'use client';

/**
 * What a row shows beside its words: the mastery scale, or one of the two
 * settings drawn by the app's own components at their default values, the
 * Class intel switch (chat/SharedContextToggle) and the profile-visibility
 * select (CustomSelect, as Settings renders it). The settings are pictures
 * of the controls: inert, named as images, nothing saved.
 */
import { CustomSelect } from '@/components/CustomSelect';
import { SharedContextToggle } from '@/components/chat/SharedContextToggle';
import {
  CLASS_INTEL_DEFAULT,
  PROFILE_VISIBILITY_DEFAULT,
  PROFILE_VISIBILITY_OPTIONS,
  type SpecShows,
} from '@/lib/landing/slots/trust-b/specs';
import { MasteryScale } from './MasteryScale';

const ignore = () => {};

/** Settings' own option labels: the value with a capital first letter. */
const OPTIONS = PROFILE_VISIBILITY_OPTIONS.map((o) => ({ value: o, label: o[0].toUpperCase() + o.slice(1) }));

function ClassIntel() {
  return (
    <div role="img" aria-label="The app’s Class intel switch, on, its default." inert data-testid="spec-shows-class-intel" className="mt-2 flex">
      <SharedContextToggle enabled={CLASS_INTEL_DEFAULT} onChange={ignore} align="left" />
    </div>
  );
}

function ProfileVisibility() {
  return (
    <div
      role="img"
      aria-label="The app’s profile visibility setting, at its default, Public."
      inert
      data-testid="spec-shows-profile"
      className="mt-2 flex items-center gap-4"
    >
      <span className="font-sans text-md font-medium text-moss-700">Profile visibility</span>
      <CustomSelect size="sm" value={PROFILE_VISIBILITY_DEFAULT} options={OPTIONS} onChange={ignore} className="w-36" />
    </div>
  );
}

export function Shows({ what }: { what: SpecShows }) {
  if (what === 'mastery-scale') return <MasteryScale />;
  if (what === 'class-intel') return <ClassIntel />;
  return <ProfileVisibility />;
}
