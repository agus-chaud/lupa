import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { readSavedLevel, saveLevel } from "./level-store";
import { normalizarPerfil, perfilVacio, type Perfil } from "./perfil";
import type { Level } from "./types";

export function perfilPath(): string {
  return join(homedir(), ".lupa", "perfil.json");
}

export function leerPerfil(): Perfil {
  const nivel = readSavedLevel();
  try {
    return normalizarPerfil(JSON.parse(readFileSync(perfilPath(), "utf8")), nivel);
  } catch {
    return perfilVacio(nivel);
  }
}

export function guardarPerfil(perfil: Perfil): void {
  mkdirSync(join(homedir(), ".lupa"), { recursive: true });
  writeFileSync(perfilPath(), JSON.stringify(perfil, null, 2) + "\n", "utf8");
  saveLevel(perfil.nivel);
}

export function guardarNivelEnPerfil(nivel: Level): Perfil {
  const perfil = leerPerfil();
  perfil.nivel = nivel;
  guardarPerfil(perfil);
  return perfil;
}
