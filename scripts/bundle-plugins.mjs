import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const targets = [
  [join(root, "plugins", "lupa-claude"), "claude"],
  [join(root, "plugins", "lupa-codex"), "codex"],
  [join(root, "plugins", "lupa-cursor"), "cursor"],
];

for (const [target, cliente] of targets) {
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
    // Cada bundle sabe de qué plugin es, para dejar la ruta de su lupa.sh en ~/.lupa/ruta-<cliente>.
    define: { __LUPA_CLIENTE__: JSON.stringify(cliente) },
  });
  cpSync(join(root, "samples"), join(target, "samples"), { recursive: true });
}

console.log("Plugins empaquetados.");
