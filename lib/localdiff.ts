import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { esArtefactoLupa, sinArtefactosLupa } from "./artefactos";

const VACIO = process.platform === "win32" ? "NUL" : "/dev/null";
const EXCLUIR = [".", ":(exclude).lupa", ":(exclude).lupa/**", ":(exclude).tours", ":(exclude).tours/**"];

function git(cwd: string, args: string[]): string {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 8_000_000,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const err = error as { stdout?: string; status?: number };
    if (typeof err.stdout === "string" && err.stdout.length > 0) return err.stdout;
    return "";
  }
}

function untrackedDiff(cwd: string): string {
  const listed = git(cwd, ["ls-files", "--others", "--exclude-standard"]);
  const files = listed
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((file) => !esArtefactoLupa(file))
    .slice(0, 40);
  const chunks: string[] = [];
  for (const file of files) {
    if (!existsSync(join(cwd, file))) continue;
    const piece = git(cwd, ["diff", "--no-index", "--", VACIO, file]);
    if (piece.trim()) chunks.push(piece);
  }
  return chunks.join("\n");
}

export function collectStagedDiff(cwd: string): string {
  const inside = git(cwd, ["rev-parse", "--is-inside-work-tree"]).trim();
  if (inside !== "true") return "";
  return sinArtefactosLupa(git(cwd, ["diff", "--cached", "--", ...EXCLUIR]));
}

export function headActual(cwd: string): string {
  return git(cwd, ["rev-parse", "--verify", "-q", "HEAD"]).trim();
}

function workingDiff(cwd: string): string {
  const dirty = sinArtefactosLupa(git(cwd, ["diff", "HEAD", "--", ...EXCLUIR]));
  const extra = untrackedDiff(cwd);
  return sinArtefactosLupa([dirty, extra].filter((part) => part.trim()).join("\n"));
}

// Para los hooks: solo lo que cambió en este turno. Si el árbol está limpio, mira los commits
// hechos desde el HEAD que se guardó al empezar el turno, y nunca cae a commits viejos.
export function collectTurnDiff(cwd: string, headInicio?: string): { diff: string; label: string } {
  const inside = git(cwd, ["rev-parse", "--is-inside-work-tree"]).trim();
  if (inside !== "true") return { diff: "", label: "sin repo git" };
  const working = workingDiff(cwd);
  if (working.trim()) return { diff: working, label: "cambios locales sin commitear" };
  const base = (headInicio || "").trim();
  const head = headActual(cwd);
  if (!base || !head || base === head) return { diff: "", label: "sin cambios" };
  const ranged = sinArtefactosLupa(git(cwd, ["diff", `${base}..${head}`, "--", ...EXCLUIR]));
  if (ranged.trim()) return { diff: ranged, label: "commits de este turno" };
  return { diff: "", label: "sin cambios" };
}

export function collectLocalDiff(cwd: string): { diff: string; label: string } {
  const inside = git(cwd, ["rev-parse", "--is-inside-work-tree"]).trim();
  if (inside !== "true") {
    return { diff: "", label: "sin repo git" };
  }

  const working = workingDiff(cwd);
  if (working.trim()) {
    return { diff: working, label: "cambios locales sin commitear" };
  }

  const upstream = git(cwd, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]).trim();
  if (upstream) {
    const base = git(cwd, ["merge-base", "HEAD", upstream]).trim();
    if (base) {
      const ranged = sinArtefactosLupa(git(cwd, ["diff", `${base}...HEAD`, "--", ...EXCLUIR]));
      if (ranged.trim()) {
        return { diff: ranged, label: `commits desde ${upstream}` };
      }
    }
  }

  for (const branch of ["main", "master"]) {
    const exists = git(cwd, ["rev-parse", "--verify", branch]).trim();
    if (!exists) continue;
    const base = git(cwd, ["merge-base", "HEAD", branch]).trim();
    if (!base) continue;
    const ranged = sinArtefactosLupa(git(cwd, ["diff", `${base}...HEAD`, "--", ...EXCLUIR]));
    if (ranged.trim()) {
      return { diff: ranged, label: `commits desde ${branch}` };
    }
  }

  const last = sinArtefactosLupa(git(cwd, ["diff", "HEAD~1", "HEAD", "--", ...EXCLUIR]));
  if (last.trim()) return { diff: last, label: "último commit" };
  return { diff: "", label: "sin cambios" };
}
