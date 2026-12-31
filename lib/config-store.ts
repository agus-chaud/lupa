import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type ModoPrecommit = "avisar" | "bloquear" | "apagado";
export type ModoRecorrido = "grandes" | "siempre" | "a-pedido";
export type ModoAbrir = "nunca" | "grandes" | "siempre";

export interface Umbrales {
  archivos: number;
  lineas: number;
  criticos: number;
}

export interface LupaConfig {
  precommit: ModoPrecommit;
  recorrido: ModoRecorrido;
  // Cuándo abren el navegador los hooks. Por defecto solo en cambios grandes, para no abrir una pestaña por turno.
  abrir: ModoAbrir;
  umbral: Umbrales;
  avisoRecorrido: boolean;
}

export const UMBRAL_DEFAULT: Umbrales = { archivos: 4, lineas: 150, criticos: 3 };

function configPath(): string {
  return join(homedir(), ".lupa", "config.json");
}

function leerCrudo(): Record<string, unknown> {
  try {
    const raw = JSON.parse(readFileSync(configPath(), "utf8"));
    return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function leerConfig(): LupaConfig {
  const raw = leerCrudo();
  const env = process.env.LUPA_PRECOMMIT;
  let precommit: ModoPrecommit = "avisar";
  if (env === "bloquear" || env === "avisar" || env === "apagado") precommit = env;
  else if (raw.precommit === "bloquear" || raw.precommit === "apagado" || raw.precommit === "avisar") {
    precommit = raw.precommit;
  }
  const recorrido: ModoRecorrido =
    raw.recorrido === "siempre" || raw.recorrido === "a-pedido" || raw.recorrido === "grandes"
      ? raw.recorrido
      : "grandes";
  const abrir: ModoAbrir = raw.abrir === "nunca" || raw.abrir === "siempre" ? raw.abrir : "grandes";
  const umbralRaw = raw.umbral && typeof raw.umbral === "object" ? (raw.umbral as Record<string, unknown>) : {};
  const umbral: Umbrales = {
    archivos: entero(umbralRaw.archivos, UMBRAL_DEFAULT.archivos),
    lineas: entero(umbralRaw.lineas, UMBRAL_DEFAULT.lineas),
    criticos: entero(umbralRaw.criticos, UMBRAL_DEFAULT.criticos),
  };
  return { precommit, recorrido, abrir, umbral, avisoRecorrido: raw.avisoRecorrido === true };
}

function entero(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function guardarConfig(patch: Partial<Omit<LupaConfig, "umbral">> & { umbral?: Partial<Umbrales> }): LupaConfig {
  const current = leerCrudo();
  const umbralActual = current.umbral && typeof current.umbral === "object" ? (current.umbral as Record<string, unknown>) : {};
  const next = {
    ...current,
    ...patch,
    umbral: patch.umbral ? { ...UMBRAL_DEFAULT, ...umbralActual, ...patch.umbral } : current.umbral,
  };
  mkdirSync(join(homedir(), ".lupa"), { recursive: true });
  writeFileSync(configPath(), JSON.stringify(next, null, 2) + "\n", "utf8");
  return leerConfig();
}

export function modoRecorrido(): ModoRecorrido {
  return leerConfig().recorrido;
}

export function abrirAutomatico(modo: ModoAbrir, grande: boolean): boolean {
  if (modo === "siempre") return true;
  if (modo === "nunca") return false;
  return grande;
}
