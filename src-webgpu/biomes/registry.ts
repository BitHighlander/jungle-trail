export type LabBiomeId = "jungle" | "lost-cave";

export interface LabBiomeDefinition {
  id: LabBiomeId;
  label: string;
  description: string;
  assetMode: "procedural" | "local-dq";
}

export const LAB_BIOMES: readonly LabBiomeDefinition[] = [
  {
    id: "jungle",
    label: "Jungle Trail",
    description: "Procedural WebGPU jungle integration slice",
    assetMode: "procedural",
  },
  {
    id: "lost-cave",
    label: "Lost Cave Asset Atlas",
    description: "Local-only DQ asset inspection and performance slice",
    assetMode: "local-dq",
  },
] as const;

export function requestedBiome(search = window.location.search): LabBiomeId {
  return new URLSearchParams(search).get("biome") === "lost-cave" ? "lost-cave" : "jungle";
}

export function biomeUrl(id: LabBiomeId): string {
  const url = new URL(window.location.href);
  if (id === "jungle") url.searchParams.delete("biome");
  else url.searchParams.set("biome", id);
  return `${url.pathname}${url.search}`;
}
