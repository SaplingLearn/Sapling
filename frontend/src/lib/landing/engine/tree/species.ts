/*
 * The tree the landing hero grows: the Olive species and the fixed settings
 * the original App passes to its scene (github.com/cjxsez/3d_procedural_tree,
 * src/app/App.tsx and src/app/components/tree-type-panel.tsx). Olive is that
 * app's default species, and its grey-green palette is the one closest to
 * Sapling's brand greens. The greens here are Sapling's own (owner,
 * 2026-12-06): the leaves are --ld-mid, the green of the hero's floating
 * dots, and the grass is --brand-forest-bright. The trunk and the khaki
 * flower centres are the original's.
 *
 * Colours are literals because they feed WebGL materials, where CSS
 * variables don't resolve.
 */
import { DEFAULT_GROWTH_PARAMS, type FoliageMode, type GrowthParams, type LeafShape } from './types';

export const OLIVE = {
  stemColor: '#6a6a5a',
  leafColor: '#7B9E51',
  flowerCenterColor: '#c8c890',
  foliageMode: 'leaves' as FoliageMode,
  leafShape: 'oval' as LeafShape,
  defaultWobble: 0.75,
  defaultGravity: 0.50,
  defaultSplit: 0.22,
  defaultThickness: 0.011,
  defaultGrowSpeed: 0.7,
  wobbleRange: [0.15, 3.0] as const,
  gravityRange: [0.30, 0.70] as const,
  bloomRange: [0.30, 0.85] as const,
  terrainGrassColor: '#597536',
  terrainFlowerColors: ['#c8c890', '#b0a870'] as const,
};

/** App.tsx's fixed values and the Olive-derived ones it hands the scene. */
export const TREE_SETTINGS = {
  pointSize: 0.06,
  naturalness: 0.5,
  leafDensity: 0.6,
  stemOpacity: 1,
  leafOpacity: 1,
  terrainOpacity: 0.50,
  terrainDensity: 0.6,
  growSpeed: OLIVE.defaultGrowSpeed,
  growthParams: {
    wobble: OLIVE.defaultWobble,
    gravity: OLIVE.defaultGravity,
    branchAngle: 0.5,
    taper: DEFAULT_GROWTH_PARAMS.taper,
    stepSize: DEFAULT_GROWTH_PARAMS.stepSize,
  } satisfies GrowthParams,
};
