'use client';

/**
 * Guardrails, variant a ("Guardrails band"): one solid forest panel with
 * one statement, three claims the backend backs (file:line beside each in
 * lib/landing/slots/trust-a/guardrails) and, as proof, the app's chat panel
 * replaying a sample session where a student asks for a graded answer and
 * the tutor teaches the method instead (./a/Band).
 */
import type { SlotProps } from '../types';
import { Band } from './a/Band';

export function Variant(_props: SlotProps) {
  return <Band />;
}
