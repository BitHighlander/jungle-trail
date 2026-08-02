import type * as THREE from "three/webgpu";

/** Portable seam consumed by terrain, vegetation and eventual DegenQuest adapters. */
export interface GroundSampler {
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, target?: THREE.Vector3): THREE.Vector3;
}

/** World-specific exclusions stay outside the portable vegetation generators. */
export interface PlacementMask {
  densityAt(x: number, z: number): number;
  excludedAt(x: number, z: number): boolean;
}

export interface JungleQuality {
  terrainStep: number;
  vegetationRadius: number;
  densityScale: number;
}
