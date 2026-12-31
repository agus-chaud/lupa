import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Los tests corren con allowJs apagado: con allowJs, tsx transforma el index.js de parse-diff y el
// import default llega vacío ("parseDiff is not a function"). La ruta va absoluta para que la hereden
// también los procesos que los tests lanzan desde repos temporales.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tests = readdirSync(join(root, "tests"))
  .filter((file) => file.endsWith(".test.ts"))
  .map((file) => join("tests", file));
const tsx = join(root, "node_modules", "tsx", "dist", "cli.mjs");
const result = spawnSync(process.execPath, [tsx, "--test", ...tests], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, TSX_TSCONFIG_PATH: join(root, "tsconfig.test.json") },
});
process.exit(result.status ?? 1);
