import { build } from "esbuild";
await build({
  entryPoints: ["web.jsx"],
  bundle: true,
  minify: true,
  outdir: "public",
});
