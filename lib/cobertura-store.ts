import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { guardarConfig, leerConfig, type ModoPrecommit } from "./config-store";
import { normalizarRevisiones, revisionesVacias, type RevisionStore } from "./cobertura";

export type { ModoPrecommit };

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
  return leerConfig().precommit;
}

export function guardarModoPrecommit(modo: ModoPrecommit): void {
  guardarConfig({ precommit: modo });
}
