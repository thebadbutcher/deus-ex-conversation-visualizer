// Builds the site into docs/ (served by GitHub Pages): bundles src/ into docs/js/app.js and copies static/.
// The data files, docs/js/conversations.js and docs/js/texts.js, are written by conversation_tools/.
import { build } from "esbuild";
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const site = join(here, "..", "docs");

mkdirSync(join(site, "js"), { recursive: true });
await build({
  entryPoints: [join(here, "src", "main.ts")],
  outfile: join(site, "js", "app.js"),
  bundle: true,
  format: "iife", // a classic script, so the page also works when opened straight from disk
  target: "es2020",
  minify: true,
  legalComments: "eof",
  logLevel: "info",
});
cpSync(join(here, "static"), site, { recursive: true });
console.log("site written to " + site);
