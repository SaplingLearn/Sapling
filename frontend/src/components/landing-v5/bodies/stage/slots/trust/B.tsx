'use client';

/**
 * Guardrails, variant b ("Spec sheet"): Sapling at a glance, set as a
 * hardware page sets its tech specs. Three groups (what it reads, how it
 * teaches, your work and data), four rows each, every value checked against
 * the code (file:line beside each in lib/landing/slots/trust-b/specs). A
 * still, typographic piece on one paper sheet; its only motion is each
 * group's rule drawing in and its rows settling (./b/SpecGroup).
 */
import type { SlotProps } from '../types';
import { SpecSheet } from './b/SpecSheet';

export function Variant(_props: SlotProps) {
  return <SpecSheet />;
}
