/**
 * Temporary comparison harness: each slot variant's chunk, fetched only
 * when picked. A new variant adds its line here and in registry.ts.
 */
import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { StageIndex } from '../StageIndex';
import type { SlotKey } from './registry';
import type { SlotProps } from './types';

const Pending = () => <div aria-hidden className="min-h-[60svh]" />;

const load = (p: Promise<{ Variant: ComponentType<SlotProps> }>) => p.then((m) => m.Variant);

export const LAZY: Record<SlotKey, Record<string, ComponentType<SlotProps>>> = {
  more: {
    a: dynamic(() => load(import('./more/A')), { loading: Pending }),
    b: dynamic(() => load(import('./more/B')), { loading: Pending }),
    c: dynamic(() => load(import('./more/C')), { loading: Pending }),
    now: StageIndex,
  },
  screens: {
    a: dynamic(() => load(import('./screens/A')), { loading: Pending }),
    b: dynamic(() => load(import('./screens/B')), { loading: Pending }),
    c: dynamic(() => load(import('./screens/C')), { loading: Pending }),
  },
  start: {
    a: dynamic(() => load(import('./start/A')), { loading: Pending }),
    b: dynamic(() => load(import('./start/B')), { loading: Pending }),
  },
  trust: {
    a: dynamic(() => load(import('./trust/A')), { loading: Pending }),
    b: dynamic(() => load(import('./trust/B')), { loading: Pending }),
  },
};
