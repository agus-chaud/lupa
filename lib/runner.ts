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

function comillasShell(part: string): string {
  return `'${part.replace(/'/g, `'\\''`)}'`;
}

// La línea chequea que node y el script de Lupa sigan existiendo: si se desinstala o se mueve el plugin, el commit sigue.
// Fuera de bloquear, un error de Lupa tampoco frena el commit.
export function lineaHookPrecommit(modo: "avisar" | "bloquear" | "apagado" = "avisar"): string {
  const argv = [process.execPath, ...argvLupa(["precommit"])];
  const archivos = argv.slice(0, -1).map((part) => `[ -f ${comillasShell(part)} ]`).join(" && ");
  const comando = argv.map(comillasShell).join(" ");
  const seguir = modo === "bloquear" ? "" : " || true";
  return `# lupa-precommit\nif ${archivos}; then ${comando}${seguir}; fi\n`;
}

// Saca solo lo que instaló Lupa: el marcador, la línea que le sigue y líneas viejas que llamaban a lupa.ts o lupa.mjs.
export function sinLineasLupa(hook: string): string {
  return hook
    .split("\n")
    .filter((line, index, lines) => {
      if (line.includes("# lupa-precommit")) return false;
      if ((lines[index - 1] || "").includes("# lupa-precommit")) return false;
      if (/\bprecommit\b/.test(line) && /lupa\.(ts|mjs)/.test(line)) return false;
      return true;
    })
    .join("\n");
}
