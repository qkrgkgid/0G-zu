import { build } from "esbuild";
await build({
  entryPoints: ["web.jsx", "sheet-worker.js"],
  bundle: true,
  minify: !process.env.DEBUG,
  outdir: "public",
});
import { copyFile } from "node:fs/promises";
for (const file of [
  "pdf.min.mjs",
  "pdf.worker.min.mjs",
  "pdf.renderer.min.mjs",
])
  await copyFile("node_modules/pdfjs-dist/build/" + file, "public/" + file);
