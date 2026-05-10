import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

const bundles = [
  {
    entry: "src/index.ts",
    name: "JapanChoropleth",
    fileName: "japan-choropleth.global.min.js"
  },
  {
    entry: "src/prefectures.ts",
    name: "JapanChoroplethPrefectures",
    fileName: "prefectures.global.min.js"
  },
  {
    entry: "src/municipalities.ts",
    name: "JapanChoroplethMunicipalities",
    fileName: "municipalities.global.min.js"
  },
  {
    entry: "src/electoral-districts.ts",
    name: "JapanChoroplethElectoralDistricts",
    fileName: "electoral-districts.global.min.js"
  },
  {
    entry: "src/municipality-district-intersections.ts",
    name: "JapanChoroplethMunicipalityDistrictIntersections",
    fileName: "municipality-district-intersections.global.min.js"
  }
];

for (const bundle of bundles) {
  await build({
    root,
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    build: {
      emptyOutDir: false,
      minify: "esbuild",
      outDir: "dist",
      sourcemap: false,
      lib: {
        entry: resolve(root, bundle.entry),
        formats: ["iife"],
        name: bundle.name,
        fileName: () => bundle.fileName
      },
      rollupOptions: {
        external: ["leaflet"],
        output: {
          globals: {
            leaflet: "L"
          }
        }
      }
    }
  });
}
