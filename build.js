import { build } from "esbuild";
await build({
  entryPoints: ["web.jsx", "sheet-worker.js"],
  bundle: true,
  minify: true,
  outdir: "public",
});
