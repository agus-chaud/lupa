import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const targets = [
  join(root, "plugins", "lupa-claude"),
  join(root, "plugins", "lupa-codex"),
  join(root, "plugins", "lupa-cursor"),
];

for (const target of targets) {
  const dist = join(target, "dist");
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  await build({
    entryPoints: [join(root, "cli", "lupa.ts")],
    outfile: join(dist, "lupa.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    banner: {
      js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
    },
    external: ["web-tree-sitter", "@2h2d/tree-sitter-wasms"],
  });
  cpSync(join(root, "samples"), join(target, "samples"), { recursive: true });
}

console.log("Plugins empaquetados.");
