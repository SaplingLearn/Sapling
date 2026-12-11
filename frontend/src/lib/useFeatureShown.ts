"use client";
import { useFlagMap } from "@/context/FlagsContext";

/**
 * Whether a feature a `hide_<feature>` flag can hide may show for this
 * student: only once their flags have loaded and the flag is not "on".
 *
 * For a surface that belongs to the hidden feature itself (the achievement
 * unlock popup, the profile's achievements), as the nav treats its rows: held
 * back while flags load, so a hidden feature never shows for a moment and
 * then goes. `useFlag` reads "off" while loading and is the wrong check
 * here. Off the app shell there are no flags: shown.
 */
export function useFeatureShown(flag: string): boolean {
  const { flags, ready } = useFlagMap();
  return ready && flags[flag] !== "on";
}
