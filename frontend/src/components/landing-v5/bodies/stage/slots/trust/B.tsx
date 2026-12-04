'use client';

/**
 * Guardrails, variant b ("Spec sheet"): the fine print, set as a hardware
 * page sets its tech specs. Two groups (files and quizzes, who sees what),
 * every value held to the code it cites (lib/landing/slots/trust-b/specs,
 * checked by the test). A still, typographic piece on one paper sheet, with
 * the mastery scale and the app's own Class intel switch and profile select
 * at their defaults; its only motion is each group's rule drawing in and its
 * rows settling (./b/SpecGroup).
 */
import type { SlotProps } from '../types';
import { SpecSheet } from './b/SpecSheet';

export function Variant(_props: SlotProps) {
  return <SpecSheet />;
}
