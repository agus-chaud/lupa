import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const script = resolve(root, "plugins", "lupa-cursor", "scripts", "lupa.sh");

// npm run corre el script con el directorio de Lupa como cwd. El proyecto es el argumento o, si no hay,
// la carpeta desde donde se llamó a npm (INIT_CWD). Nunca el repo de Lupa.
const arg = process.argv[2];
const proyecto = resolve(arg || process.env.INIT_CWD || process.cwd());
if (!existsSync(proyecto) || !statSync(proyecto).isDirectory()) {
  console.error(`No encontré la carpeta del proyecto: ${proyecto}`);
  process.exit(1);
}
if (proyecto === root && !arg) {
  console.error("Estás parado en el repo de Lupa. Pasá la carpeta de tu proyecto: npm run hook-grok -- /ruta/a/tu/proyecto");
  process.exit(1);
}

const destDir = resolve(proyecto, ".grok", "hooks");
const dest = resolve(destDir, "lupa.json");

const command = `${JSON.stringify(script)} hook`;
const json = {
  hooks: {
    UserPromptSubmit: [{ hooks: [{ type: "command", command, timeout: 15 }] }],
    Stop: [{ hooks: [{ type: "command", command, timeout: 90 }] }],
    PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command, timeout: 30 }] }],
  },
};

mkdirSync(destDir, { recursive: true });
writeFileSync(dest, JSON.stringify(json, null, 2) + "\n", "utf8");
console.log(`Hook de Grok Build escrito en ${dest}`);
console.log("La ruta del script ya es absoluta. Confiá la carpeta con /hooks-trust.");
console.log("No copies además .cursor/hooks.json en ese proyecto: la terminal lee los dos y correría Lupa dos veces.");
