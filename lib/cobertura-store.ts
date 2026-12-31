import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { normalizarRevisiones, revisionesVacias, type RevisionStore } from "./cobertura";

export type ModoPrecommit = "avisar" | "bloquear";

export function revisionesPath(cwd: string): string {
  return join(cwd, ".lupa", "revisiones.json");
}

export function leerRevisiones(cwd: string): RevisionStore {
  try {
    return normalizarRevisiones(JSON.parse(readFileSync(revisionesPath(cwd), "utf8")));
  } catch {
    return revisionesVacias();
  }
}

export function guardarRevisiones(cwd: string, store: RevisionStore): void {
  mkdirSync(join(cwd, ".lupa"), { recursive: true });
  writeFileSync(revisionesPath(cwd), JSON.stringify(store, null, 2) + "\n", "utf8");
}

export function leerModoPrecommit(): ModoPrecommit {
  if (process.env.LUPA_PRECOMMIT === "bloquear") return "bloquear";
  if (process.env.LUPA_PRECOMMIT === "avisar") return "avisar";
  try {
    const raw = JSON.parse(readFileSync(join(homedir(), ".lupa", "config.json"), "utf8")) as {
      precommit?: string;
    };
    if (raw.precommit === "bloquear") return "bloquear";
  } catch {
    // default
  }
  return "avisar";
}

export function guardarModoPrecommit(modo: ModoPrecommit): void {
  mkdirSync(join(homedir(), ".lupa"), { recursive: true });
  writeFileSync(join(homedir(), ".lupa", "config.json"), JSON.stringify({ precommit: modo }, null, 2) + "\n", "utf8");
}
