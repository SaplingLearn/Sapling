'use client';

/**
 * Guardrails, variant a ("Dark band"): one solid panel answering cheating
 * and files, with three claims the code backs and, as proof, a replayed
 * example of the tutor's answer to "just give me the answer" (./a/Band).
 */
import type { SlotProps } from '../types';
import { Band } from './a/Band';

export function Variant(_props: SlotProps) {
  return <Band />;
}
