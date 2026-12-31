import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function entradaLupa(): string {
  const argv = process.argv[1] ? resolve(process.argv[1]) : "";
  if (argv && existsSync(argv)) return argv;
  return fileURLToPath(import.meta.url);
}

function tsxCli(entry: string): string | null {
  const candidates = [
    resolve(dirname(entry), "..", "node_modules", "tsx", "dist", "cli.mjs"),
    resolve(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function argvLupa(args: string[]): string[] {
  const entry = entradaLupa();
  if (entry.endsWith(".ts") || entry.endsWith(".mts") || entry.endsWith(".cts")) {
    const tsx = tsxCli(entry);
    if (!tsx) {
      throw new Error("Lupa no encontró tsx para correr el CLI TypeScript. Corré npm install en el repo de Lupa.");
    }
    return [tsx, entry, ...args];
  }
  return [entry, ...args];
}

export function lineaHookPrecommit(): string {
  const argv = [process.execPath, ...argvLupa(["precommit"])].map((part) => JSON.stringify(part)).join(" ");
  return `# lupa-precommit\n${argv}\n`;
}
