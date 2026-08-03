import { chromium } from "playwright";
import { createServer } from "vite";

const viewports = (process.env.JUNGLE_BENCH_VIEWPORTS ?? "1280x720,1920x1080,2560x1440")
  .split(",")
  .map((entry) => {
    const [width, height] = entry.split("x").map(Number);
    if (!Number.isFinite(width) || !Number.isFinite(height)) {
      throw new Error(`Invalid viewport: ${entry}`);
    }
    return { width, height };
  });

const samples = Math.max(60, Number(process.env.JUNGLE_BENCH_FRAMES ?? 180));
const externalUrl = process.env.JUNGLE_URL;
const biome = process.env.JUNGLE_BENCH_BIOME ?? "jungle";
const modes = (process.env.JUNGLE_BENCH_MODES ?? "baseline,wind,post,integrated")
  .split(",")
  .map((mode) => mode.trim())
  .filter(Boolean);
let server;
let browser;

const percentile = (sorted, value) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * value))];

try {
  let url = externalUrl;
  if (!url) {
    server = await createServer({
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0, strictPort: false },
    });
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === "string") throw new Error("Vite benchmark server has no TCP address");
    url = `http://127.0.0.1:${address.port}/webgpu.html`;
  }

  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-angle=metal"],
  });
  const page = await browser.newPage({ viewport: viewports[0] });
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  let adapter = null;
  const rows = [];
  let status = "";
  for (const mode of modes) {
    const target = new URL(url);
    if (biome !== "jungle") target.searchParams.set("biome", biome);
    if (mode === "baseline") {
      target.searchParams.set("post", "off");
      target.searchParams.set("wind", "off");
      target.searchParams.set("adaptive", "off");
    } else if (mode === "wind") {
      target.searchParams.set("post", "off");
      target.searchParams.set("adaptive", "off");
    } else if (mode === "post") {
      target.searchParams.set("wind", "off");
      target.searchParams.set("adaptive", "off");
    } else if (mode === "integrated") {
      target.searchParams.set("adaptive", "off");
    } else if (mode !== "adaptive") {
      throw new Error(`Unknown benchmark mode: ${mode}`);
    }
    await page.goto(target.href, { waitUntil: "networkidle", timeout: 180_000 });
    await page.waitForFunction(
      () => Boolean(window.__jungleLab) && document.querySelector("#status")?.textContent?.includes("Native WebGPU"),
      null,
      { timeout: 180_000 },
    );
    await page.waitForTimeout(2_000);
    if (!adapter) {
      adapter = await page.evaluate(async () => {
        const gpuAdapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
        return {
          webgpu: Boolean(navigator.gpu),
          vendor: gpuAdapter?.info?.vendor ?? "unknown",
          architecture: gpuAdapter?.info?.architecture ?? "unknown",
          device: gpuAdapter?.info?.device ?? "unknown",
          description: gpuAdapter?.info?.description ?? "unknown",
          userAgent: navigator.userAgent,
        };
      });
    }
    status = await page.locator("#status").textContent() ?? "";

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(750);
      const result = await page.evaluate(async ({ sampleCount }) => {
        const lab = window.__jungleLab;
        if (!lab) throw new Error("Jungle lab diagnostics are unavailable");

        const deltas = await new Promise((resolve) => {
          const values = [];
          let previous = performance.now();
          const frame = (time) => {
            values.push(time - previous);
            previous = time;
            if (values.length < sampleCount + 10) requestAnimationFrame(frame);
            else resolve(values.slice(10));
          };
          requestAnimationFrame(frame);
        });
        const gpuSamples = [];
        for (let sample = 0; sample < 7; sample++) {
          await new Promise((resolve) => {
            let frames = 0;
            const next = () => {
              frames++;
              if (frames < 4) requestAnimationFrame(next);
              else resolve();
            };
            requestAnimationFrame(next);
          });
          const measured = await lab.resolveGpuTiming();
          if (typeof measured === "number" && Number.isFinite(measured)) gpuSamples.push(measured);
        }
        gpuSamples.sort((a, b) => a - b);
        const gpuMs = gpuSamples[Math.floor(gpuSamples.length / 2)] ?? null;
        const sorted = [...deltas].sort((a, b) => a - b);
        const render = lab.renderer.info.render;
        return {
          frameMs: sorted,
          gpuMs,
          gpuSamples,
          drawCalls: render.drawCalls,
          triangles: render.triangles,
          points: render.points,
          lines: render.lines,
          memory: lab.renderer.info.memory,
          pixelRatio: lab.renderer.getPixelRatio(),
          instances: lab.vegetation?.stats.instances ?? 0,
          batches: lab.vegetation?.stats.batches ?? 0,
          sourceVertices: lab.vegetation?.stats.sourceVertices ?? lab.lostCave?.vertices ?? 0,
          features: lab.features,
          lostCave: lab.lostCave,
        };
      }, { sampleCount: samples });

      rows.push({
        mode,
        biome,
        viewport: `${viewport.width}x${viewport.height}`,
        pixelRatio: result.pixelRatio,
        cpuP50Ms: percentile(result.frameMs, 0.50),
        cpuP95Ms: percentile(result.frameMs, 0.95),
        cpuP99Ms: percentile(result.frameMs, 0.99),
        gpuMs: result.gpuMs,
        gpuSamples: result.gpuSamples,
        drawCalls: result.drawCalls,
        triangles: result.triangles,
        instances: result.instances,
        batches: result.batches,
        sourceVertices: result.sourceVertices,
        features: result.features,
        lostCave: result.lostCave,
        memory: result.memory,
      });
    }
  }

  const report = { generatedAt: new Date().toISOString(), url, adapter, status, samples, modes, biome, errors, rows };
  console.log(JSON.stringify(report, null, 2));
  console.log("\n| mode | biome | viewport | frame p50 | frame p95 | GPU | draws | triangles |");
  console.log("|---|---|---|---:|---:|---:|---:|---:|");
  for (const row of rows) {
    console.log(`| ${row.mode} | ${row.biome} | ${row.viewport} | ${row.cpuP50Ms.toFixed(2)} ms | ${row.cpuP95Ms.toFixed(2)} ms | ${row.gpuMs?.toFixed(2) ?? "n/a"} ms | ${row.drawCalls.toLocaleString()} | ${row.triangles.toLocaleString()} |`);
  }
  if (errors.length) process.exitCode = 1;
} finally {
  await browser?.close();
  await server?.close();
}
