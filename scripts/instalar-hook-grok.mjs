import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const script = resolve(root, "plugins", "lupa-cursor", "scripts", "lupa.sh");
const destDir = resolve(process.cwd(), ".grok", "hooks");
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
