import React from "react";

/**
 * A skeleton block sized entirely by its class: a CSS module gives it width,
 * height and (on `:global(.skeleton).x`) radius, so a page skeleton can mirror
 * its page's stylesheet, breakpoints included, with no inline sizes. The
 * shimmer is the global `.skeleton` rule (globals.css); reduced motion stops it.
 */
export function SkeletonBlock({ className }: { className?: string }) {
  return <div aria-hidden className={className ? `skeleton ${className}` : "skeleton"} />;
}
