import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createReadStream, existsSync, statSync } from "node:fs";
import { defineConfig } from "vite";

const root = dirname(fileURLToPath(import.meta.url));
const dqAssetRoot = process.env.DQ_ASSET_ROOT;
const lostCaveAsset = dqAssetRoot
  ? resolve(dqAssetRoot, "models/dungeon/LostCave_Atlas.glb")
  : null;

export default defineConfig({
  plugins: [{
    name: "dq-local-asset-allowlist",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = request.url?.split("?", 1)[0];
        if (pathname !== "/__dq_assets/lost-cave-atlas.glb") {
          next();
          return;
        }
        if (!lostCaveAsset || !existsSync(lostCaveAsset)) {
          response.statusCode = 404;
          response.end("Set DQ_ASSET_ROOT to DQ's src/demo/public directory");
          return;
        }
        response.statusCode = 200;
        response.setHeader("Content-Type", "model/gltf-binary");
        response.setHeader("Content-Length", statSync(lostCaveAsset).size);
        createReadStream(lostCaveAsset).pipe(response);
      });
    },
  }],
  build: {
    rollupOptions: {
      input: {
        webgpu: resolve(root, "webgpu.html"),
      },
    },
  },
});
