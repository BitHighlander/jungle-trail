import * as THREE from "three/webgpu";
import { JUNGLE_BOUNDS, JungleGround } from "./ground";

export interface TerrainBuild {
  geometry: THREE.BufferGeometry;
  triangles: number;
  vertices: number;
}

export function buildJungleTerrain(ground: JungleGround, step = 1): TerrainBuild {
  const columns = Math.round((JUNGLE_BOUNDS.x1 - JUNGLE_BOUNDS.x0) / step) + 1;
  const rows = Math.round((JUNGLE_BOUNDS.z0 - JUNGLE_BOUNDS.z1) / step) + 1;
  const vertices = columns * rows;
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const uv = new Float32Array(vertices * 2);
  const trail = new Float32Array(vertices);
  const hollow = new Float32Array(vertices);
  const heights = new Float32Array(vertices);
  const normal = new THREE.Vector3();

  // Sample CPU-authoritative height once. Normals and hollows are finite
  // differences over this field, not fresh procedural evaluations per vertex.
  for (let row = 0; row < rows; row++) {
    const z = JUNGLE_BOUNDS.z0 - row * step;
    for (let column = 0; column < columns; column++) {
      const x = JUNGLE_BOUNDS.x0 + column * step;
      const index = row * columns + column;
      heights[index] = ground.heightAt(x, z);
      trail[index] = ground.trailWeightAt(x, z);
    }
  }

  const at = (column: number, row: number): number =>
    heights[Math.max(0, Math.min(rows - 1, row)) * columns
      + Math.max(0, Math.min(columns - 1, column))];

  for (let row = 0; row < rows; row++) {
    const z = JUNGLE_BOUNDS.z0 - row * step;
    for (let column = 0; column < columns; column++) {
      const x = JUNGLE_BOUNDS.x0 + column * step;
      const index = row * columns + column;
      const positionOffset = index * 3;
      positions[positionOffset] = x;
      positions[positionOffset + 1] = heights[index];
      positions[positionOffset + 2] = z;
      const left = at(column - 1, row);
      const right = at(column + 1, row);
      const down = at(column, row + 1);
      const up = at(column, row - 1);
      normal.set(left - right, step * 2, down - up).normalize();
      normals[positionOffset] = normal.x;
      normals[positionOffset + 1] = normal.y;
      normals[positionOffset + 2] = normal.z;
      uv[index * 2] = (x - JUNGLE_BOUNDS.x0) / (JUNGLE_BOUNDS.x1 - JUNGLE_BOUNDS.x0);
      uv[index * 2 + 1] = (JUNGLE_BOUNDS.z0 - z) / (JUNGLE_BOUNDS.z0 - JUNGLE_BOUNDS.z1);
      const average = (left + right + down + up) * 0.25;
      hollow[index] = Math.max(0, Math.min(1, (average - heights[index]) * 4));
    }
  }

  const triangles = (columns - 1) * (rows - 1) * 2;
  const indices = new Uint32Array(triangles * 3);
  let offset = 0;
  for (let row = 0; row < rows - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      const a = row * columns + column;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices[offset++] = a;
      indices[offset++] = b;
      indices[offset++] = c;
      indices[offset++] = b;
      indices[offset++] = d;
      indices[offset++] = c;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute("trailWeight", new THREE.BufferAttribute(trail, 1));
  geometry.setAttribute("hollow", new THREE.BufferAttribute(hollow, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return { geometry, triangles, vertices };
}
