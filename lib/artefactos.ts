import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const PREFIJOS = [".lupa/", ".tours/"];

export function esArtefactoLupa(file: string): boolean {
  const path = file.replace(/\\/g, "/").replace(/^\.\//, "");
  if (path === ".lupa" || path === ".tours") return true;
  return PREFIJOS.some((prefix) => path.startsWith(prefix) || path.includes(`/${prefix}`));
}

export function sinArtefactosLupa(diff: string): string {
  if (!diff.trim()) return "";
  const parts = diff.split(/(?=^diff --git )/m);
  const kept = parts.filter((part) => {
    const header = part.match(/^diff --git a\/(.+?) b\/(.+)$/m);
    if (!header) return part.trim().length > 0 && !part.includes(".lupa/") && !part.includes(".tours/");
    return !esArtefactoLupa(header[1]) && !esArtefactoLupa(header[2]);
  });
  return kept.join("").trim() ? kept.join("") : "";
}

// Lo que Lupa escribe en el proyecto (prompts, diffs, informes, el recorrido) no se tiene que commitear.
// Va a .git/info/exclude, que no está versionado, para no tocar el .gitignore del usuario.
export const EXCLUIDOS_GIT = [".lupa/", ".tours/lupa.tour"];

export function excluirArtefactosLupa(cwd: string): void {
  let path = "";
  try {
    path = execFileSync("git", ["rev-parse", "--git-path", "info/exclude"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return;
  }
  if (!path) return;
  const exclude = resolve(cwd, path);
  try {
    const current = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
    const lines = new Set(current.split("\n").map((line) => line.trim()));
    const faltan = EXCLUIDOS_GIT.filter((entry) => !lines.has(entry) && !lines.has(`/${entry}`));
    if (!faltan.length) return;
    mkdirSync(dirname(exclude), { recursive: true });
    const sep = current && !current.endsWith("\n") ? "\n" : "";
    appendFileSync(exclude, `${sep}# lupa\n${faltan.join("\n")}\n`, "utf8");
  } catch {
    // sin permiso para escribir en .git: Lupa sigue igual
  }
}
