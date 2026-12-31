import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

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
    .filter((file) => !file.startsWith(".lupa/"))
    .slice(0, 40);
  const chunks: string[] = [];
  for (const file of files) {
    if (!existsSync(join(cwd, file))) continue;
    const piece = git(cwd, ["diff", "--no-index", "--", "/dev/null", file]);
    if (piece.trim()) chunks.push(piece);
  }
  return chunks.join("\n");
}

export function collectStagedDiff(cwd: string): string {
  const inside = git(cwd, ["rev-parse", "--is-inside-work-tree"]).trim();
  if (inside !== "true") return "";
  return git(cwd, ["diff", "--cached"]);
}

export function collectLocalDiff(cwd: string): { diff: string; label: string } {
  const inside = git(cwd, ["rev-parse", "--is-inside-work-tree"]).trim();
  if (inside !== "true") {
    return { diff: "", label: "sin repo git" };
  }

  const dirty = git(cwd, ["diff", "HEAD"]);
  const extra = untrackedDiff(cwd);
  const working = [dirty, extra].filter((part) => part.trim()).join("\n");
  if (working.trim()) {
    return { diff: working, label: "cambios locales sin commitear" };
  }

  const upstream = git(cwd, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]).trim();
  if (upstream) {
    const base = git(cwd, ["merge-base", "HEAD", upstream]).trim();
    if (base) {
      const ranged = git(cwd, ["diff", `${base}...HEAD`]);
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
    const ranged = git(cwd, ["diff", `${base}...HEAD`]);
    if (ranged.trim()) {
      return { diff: ranged, label: `commits desde ${branch}` };
    }
  }

  const last = git(cwd, ["diff", "HEAD~1", "HEAD"]);
  if (last.trim()) return { diff: last, label: "último commit" };
  return { diff: "", label: "sin cambios" };
}
